import { fetchPreviewImage, validatePreviewImage } from './previewImage.ts';
import { parseDialUrl } from './speedDial.ts';

type ArtworkKind = 'og' | 'twitter' | 'icon';
type MetadataElement = Pick<Element, 'localName' | 'getAttribute'>;
interface ArtworkCandidate {
  kind: ArtworkKind;
  url: string;
}

export interface SiteArtwork {
  kind: ArtworkKind | 'chrome';
  url: string;
  image: Blob;
}

const MAX_HTML_BYTES = 512 * 1024;
const MAX_PER_KIND = 2;
const METADATA_KINDS = ['og', 'twitter', 'icon'] as const;
const RASTER_HEADERS: Readonly<Record<string, RegExp>> = {
  'image/png': /^\x89PNG\r\n\x1a\n/,
  'image/jpeg': /^\xff\xd8\xff/,
  'image/webp': /^RIFF[\s\S]{4}WEBP/,
  'image/gif': /^GIF8[79]a/,
  'image/x-icon': /^\x00\x00\x01\x00/,
  'image/vnd.microsoft.icon': /^\x00\x00\x01\x00/,
};

export function googleImagesUrl(site: URL): string {
  const search = new URL('https://www.google.com/search');
  search.searchParams.set('tbm', 'isch');
  search.searchParams.set('q', site.hostname);
  return search.href;
}

export function artworkCandidates(elements: Iterable<MetadataElement>, site: URL): ArtworkCandidate[] {
  const candidates: Record<ArtworkKind, ArtworkCandidate[]> = { og: [], twitter: [], icon: [] };
  const seen = new Set<string>();

  for (const element of elements) {
    let kind: ArtworkKind;
    let value: string | null;
    if (element.localName === 'meta') {
      const property = (element.getAttribute('property') ?? element.getAttribute('name'))?.trim().toLowerCase();
      if (property === 'og:image' || property === 'og:image:url' || property === 'og:image:secure_url') kind = 'og';
      else if (property === 'twitter:image' || property === 'twitter:image:src') kind = 'twitter';
      else continue;
      value = element.getAttribute('content');
    } else {
      const rel = element.getAttribute('rel')?.toLowerCase().split(/\s+/);
      if (!rel?.some((token) => token === 'icon' || token === 'apple-touch-icon' || token === 'apple-touch-icon-precomposed')) continue;
      kind = 'icon';
      value = element.getAttribute('href');
    }

    if (!value?.trim() || candidates[kind].length >= MAX_PER_KIND) continue;
    try {
      const url = parseDialUrl(new URL(value, site).href);
      if (!url) continue;
      url.hash = '';
      if (seen.has(url.href)) continue;
      seen.add(url.href);
      candidates[kind].push({ kind, url: url.href });
    } catch {
      continue;
    }
  }
  return METADATA_KINDS.flatMap((kind) => candidates[kind]);
}

async function pageCandidates(site: URL, signal: AbortSignal): Promise<ArtworkCandidate[]> {
  const response = await fetch(site.href, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal,
  });
  if (!response.ok || !response.body || response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'text/html') {
    await response.body?.cancel();
    return [];
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = '';
  let remaining = MAX_HTML_BYTES;
  try {
    while (remaining > 0) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value.subarray(0, remaining), { stream: true });
      remaining -= value.length;
    }
  } finally {
    await reader.cancel();
  }
  signal.throwIfAborted();
  // Keep the template detached so the page's scripts and subresources never run.
  const template = document.createElement('template');
  template.innerHTML = html + decoder.decode();
  return artworkCandidates(Array.from(template.content.querySelectorAll('meta[property], meta[name], link[rel]')), site);
}

export async function rasterArtwork(image: Blob, icon: boolean): Promise<Blob> {
  const header = new Uint8Array(await image.slice(0, 12).arrayBuffer());
  if (!RASTER_HEADERS[image.type]?.test(String.fromCharCode(...header))) throw new Error('Invalid raster image');
  const bitmap = await createImageBitmap(image);
  try {
    if (!icon) return image;
    // Pad icons so the tile's cover crop keeps the complete mark visible.
    const scale = Math.min(1, 128 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const size = 2 * Math.max(width, height);
    const canvas = new OffscreenCanvas(size, size);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Unable to render icon');
    context.drawImage(bitmap, (size - width) / 2, (size - height) / 2, width, height);
    return await canvas.convertToBlob({ type: 'image/png' });
  } finally {
    bitmap.close();
  }
}

async function chromeArtwork(site: URL, signal: AbortSignal): Promise<SiteArtwork | undefined> {
  if (location.protocol !== 'chrome-extension:') return;
  const icon = new URL('/_favicon/', location.origin);
  icon.searchParams.set('pageUrl', site.href);
  icon.searchParams.set('size', '32');
  const response = await fetch(icon, { credentials: 'omit', referrerPolicy: 'no-referrer', signal });
  if (!response.ok) return;
  const blob = await response.blob();
  // Chrome's internal favicon endpoint can omit the PNG Content-Type.
  const png = blob.type ? blob : blob.slice(0, blob.size, 'image/png');
  const image = await rasterArtwork(validatePreviewImage(png), true);
  return { kind: 'chrome', url: icon.href, image };
}

export async function findSiteArtwork(site: URL, signal: AbortSignal): Promise<SiteArtwork[]> {
  if (!parseDialUrl(site.href)) return [];
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  const local = chromeArtwork(site, timeout).catch(() => undefined);
  const metadata = await pageCandidates(site, timeout).catch(() => []);
  const remote = (await Promise.allSettled(metadata.map(async ({ kind, url }): Promise<SiteArtwork> => ({
    kind, url, image: await rasterArtwork(await fetchPreviewImage(url, timeout), kind === 'icon'),
  })))).flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
  const cached = await local;
  signal.throwIfAborted();
  return cached ? [cached, ...remote] : remote;
}
