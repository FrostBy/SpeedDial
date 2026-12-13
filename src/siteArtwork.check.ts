import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setLanguage } from './i18n.ts';
import { fetchPreviewImage, validatePreviewImage } from './previewImage.ts';
import { artworkCandidates, googleImagesUrl, rasterArtwork } from './siteArtwork.ts';

function element(localName: string, attributes: Record<string, string>) {
  return { localName, getAttribute: (name: string) => attributes[name] ?? null };
}

test('artwork candidates resolve relative raster URLs, deduplicate and bound each metadata source', () => {
  const site = new URL('https://example.test/section/page');
  const candidates = artworkCandidates([
    element('meta', { property: 'og:image', content: './cover.png' }),
    element('meta', { property: 'og:image', content: './cover.png#duplicate' }),
    element('meta', { property: 'og:image', content: 'https://user:pass@private.test/cover.png' }),
    element('meta', { property: 'og:image', content: 'data:image/png;base64,AAAA' }),
    element('meta', { property: 'og:image:secure_url', content: 'https://cdn.test/other.png' }),
    element('meta', { property: 'og:image', content: '/beyond-limit.png' }),
    element('meta', { name: 'twitter:image', content: '../social.jpg' }),
    element('link', { rel: 'shortcut ICON', href: '/favicon.ico' }),
    element('link', { rel: 'stylesheet', href: 'https://third-party.test/site.css' }),
  ], site);
  assert.deepEqual(candidates, [
    { kind: 'og', url: 'https://example.test/section/cover.png' },
    { kind: 'og', url: 'https://cdn.test/other.png' },
    { kind: 'twitter', url: 'https://example.test/social.jpg' },
    { kind: 'icon', url: 'https://example.test/favicon.ico' },
  ]);
});

test('Google Images receives only the hostname', () => {
  const search = new URL(googleImagesUrl(new URL('https://example.test:4443/private?q=secret#fragment')));
  assert.equal(search.origin, 'https://www.google.com');
  assert.deepEqual([...search.searchParams], [['tbm', 'isch'], ['q', 'example.test']]);
});

test('artwork rejects markup even when served with a raster content type', async () => {
  await assert.rejects(rasterArtwork(new Blob(['<svg>'], { type: 'image/png' }), false), /Invalid raster image/);
});

test('image validation follows the current language', async (context) => {
  context.after(() => setLanguage());
  const invalidImage = new Blob(['<svg>'], { type: 'image/svg+xml' });

  setLanguage('en');
  assert.throws(() => validatePreviewImage(invalidImage), /^Error: Choose a PNG/);
  await assert.rejects(fetchPreviewImage('invalid'), /^Error: Enter a direct/);

  setLanguage('ru');
  assert.throws(() => validatePreviewImage(invalidImage), /^Error: Выберите изображение/);
  await assert.rejects(fetchPreviewImage('invalid'), /^Error: Введите прямой адрес/);
});

test('artwork downloads omit credentials, refuse redirects and limit bytes', async (context) => {
  const signal = new AbortController().signal;
  const fetch = context.mock.method(globalThis, 'fetch', async () => new Response('png', {
    headers: { 'content-type': 'image/png', 'content-length': String(17 * 1024 * 1024) },
  }));
  await assert.rejects(fetchPreviewImage('https://example.test/artwork.png', signal));
  assert.deepEqual(fetch.mock.calls[0].arguments, ['https://example.test/artwork.png', {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal,
  }]);
});
