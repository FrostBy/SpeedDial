import { t } from './i18n.ts';
import { DEFAULT_PREVIEW_CAPTURE, type PreviewSettings } from './previewSettings.ts';
import { isRasterDataUrl, parseDialUrl } from './speedDial.ts';

export interface PreviewCrop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const FULL_PREVIEW_CROP: PreviewCrop = { left: 0, top: 0, right: 0, bottom: 0 };
export const PREVIEW_IMAGE_TYPES = 'image/png,image/jpeg,image/webp,image/gif';
const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const ICON_TYPES = ['image/x-icon', 'image/vnd.microsoft.icon'];

function invalidImageError(): Error {
  return new Error(t('Choose a PNG, JPEG, WebP or GIF image up to 16 MB.',
    'Выберите изображение в формате PNG, JPEG, WebP или GIF размером до 16 МБ.'));
}

export function validatePreviewImage(image: Blob): Blob {
  if (!PREVIEW_IMAGE_TYPES.split(',').includes(image.type) || image.size > MAX_IMAGE_BYTES || image.size === 0) {
    throw invalidImageError();
  }
  return image;
}

export async function fetchPreviewImage(value: string, artworkSignal?: AbortSignal): Promise<Blob> {
  const url = parseDialUrl(value);
  if (!url) throw new Error(t('Enter a direct http:// or https:// image address.',
    'Введите прямой адрес изображения с http:// или https://.'));
  const response = await fetch(url.href, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: artworkSignal ?? AbortSignal.timeout(20_000),
    redirect: artworkSignal ? 'error' : 'follow',
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(t('Could not load the image from this address.', 'Не удалось загрузить изображение по адресу.'));
  }

  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const reader = response.body.getReader();
  const isIcon = Boolean(artworkSignal && type && ICON_TYPES.includes(type));
  if (!type || (!isIcon && !PREVIEW_IMAGE_TYPES.split(',').includes(type)) ||
    Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
    await reader.cancel();
    throw invalidImageError();
  }

  const chunks: BlobPart[] = [];
  let size = 0;
  while (true) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    size += chunk.byteLength;
    if (size > MAX_IMAGE_BYTES) {
      await reader.cancel();
      throw invalidImageError();
    }
    chunks.push(chunk.slice());
  }
  const image = new Blob(chunks, { type });
  return isIcon && image.size ? image : validatePreviewImage(image);
}

export async function encodePreview(
  image: Blob,
  settings?: PreviewSettings,
  crop = FULL_PREVIEW_CROP,
): Promise<string> {
  const bitmap = await createImageBitmap(image);
  try {
    const left = Math.round(bitmap.width * crop.left / 100);
    const top = Math.round(bitmap.height * crop.top / 100);
    const sourceWidth = Math.max(1, bitmap.width - Math.round(bitmap.width * crop.right / 100) - left);
    const sourceHeight = Math.max(1, bitmap.height - Math.round(bitmap.height * crop.bottom / 100) - top);
    const scale = Math.min(1,
      (settings?.width ?? DEFAULT_PREVIEW_CAPTURE.width) / sourceWidth,
      (settings?.height ?? DEFAULT_PREVIEW_CAPTURE.height) / sourceHeight,
    );
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error(t('Could not process the image.', 'Не удалось обработать изображение.'));

    context.drawImage(bitmap, Math.min(left, bitmap.width - 1), Math.min(top, bitmap.height - 1),
      sourceWidth, sourceHeight, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: (settings?.quality ?? DEFAULT_PREVIEW_CAPTURE.quality) / 100 });
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (isRasterDataUrl(reader.result)) resolve(reader.result);
        else reject(new Error(t('Could not process the image.', 'Не удалось обработать изображение.')));
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } finally {
    bitmap.close();
  }
}
