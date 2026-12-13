export const LABEL_SIZE_MIN = 10;
export const LABEL_SIZE_MAX = 32;
export const DEFAULT_LABELS = { visible: true, size: 16, color: 'auto', bold: true };
export const DEFAULT_URL_LABELS = { visible: true, size: 12, color: 'auto', bold: false };

export interface LabelAppearance {
  color: '#000000' | '#ffffff';
  backing: boolean;
}

export interface LabelPhoto {
  width: number;
  height: number;
  // The backdrop sampler composites transparent images onto the rendered surface.
  pixels: Pick<ImageData, 'data' | 'width' | 'height'>;
}

type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;

export const DEFAULT_LABEL_APPEARANCE: LabelAppearance = { color: '#ffffff', backing: false };

function linearChannel(value: number): number {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance(red: number, green: number, blue: number): number {
  return 0.2126 * linearChannel(red) + 0.7152 * linearChannel(green) + 0.0722 * linearChannel(blue);
}

export function getContrastingColor(color: string): LabelAppearance['color'] {
  const rgb = Number.parseInt(color.slice(1), 16);
  const light = luminance(rgb >> 16, (rgb >> 8) & 0xff, rgb & 0xff);
  return (light + 0.05) ** 2 >= 0.0525 ? '#000000' : '#ffffff';
}

export function getLabelAppearance(photo: LabelPhoto, frame: Box, label: Box): LabelAppearance {
  const left = Math.max(frame.left, label.left);
  const top = Math.max(frame.top, label.top);
  const right = Math.min(frame.right, label.right);
  const bottom = Math.min(frame.bottom, label.bottom);
  if (left >= right || top >= bottom) return DEFAULT_LABEL_APPEARANCE;

  const scale = Math.max(frame.width / photo.width, frame.height / photo.height);
  const scaledWidth = photo.width * scale;
  const scaledHeight = photo.height * scale;
  const photoLeft = frame.left + (frame.width - scaledWidth) / 2;
  const photoTop = frame.top + (frame.height - scaledHeight) / 2;
  const { data, width, height } = photo.pixels;
  let darkest = 1;
  let lightest = 0;

  // Sample across the text, since averaging a mixed background can hide low contrast.
  for (const y of [0.15, 0.5, 0.85]) {
    const photoY = (top + (bottom - top) * y - photoTop) / scaledHeight;
    const row = Math.min(height - 1, Math.max(0, Math.floor(photoY * height)));
    for (const x of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const photoX = (left + (right - left) * x - photoLeft) / scaledWidth;
      const column = Math.min(width - 1, Math.max(0, Math.floor(photoX * width)));
      const index = (row * width + column) * 4;
      const light = luminance(data[index], data[index + 1], data[index + 2]);
      darkest = Math.min(darkest, light);
      lightest = Math.max(lightest, light);
    }
  }

  const blackContrast = (darkest + 0.05) / 0.05;
  const whiteContrast = 1.05 / (lightest + 0.05);
  return {
    color: whiteContrast >= blackContrast ? '#ffffff' : '#000000',
    backing: Math.max(whiteContrast, blackContrast) < 4.5,
  };
}
