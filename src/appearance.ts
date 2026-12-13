export interface AppearanceSettings {
  theme: 'dark' | 'light' | 'system';
  tileRadius: number;
  tileBorder: boolean;
  tileShadow: boolean;
  tileOpacity: number;
  previewBacking?: string;
  faviconPosition: 'hidden' | 'left' | 'right';
  titlePosition: 'above' | 'below';
  urlPosition: 'above' | 'below';
  dialControls: 'always' | 'hover';
  groupFont: 'system' | 'serif' | 'monospace';
  groupFontSize: number;
  groupBold: boolean;
  groupBackground?: string;
  activeGroupBackground?: string;
  backgroundMode: 'theme' | 'solid' | 'gradient' | 'image';
  backgroundColor: string;
  backgroundColorEnd: string;
  backgroundFit: 'cover' | 'contain' | 'stretch' | 'center' | 'tile';
  backgroundDim: number;
  backgroundBlur: number;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'dark',
  tileRadius: 14,
  tileBorder: true,
  tileShadow: false,
  tileOpacity: 100,
  faviconPosition: 'hidden',
  titlePosition: 'below',
  urlPosition: 'below',
  dialControls: 'always',
  groupFont: 'system',
  groupFontSize: 13,
  groupBold: false,
  backgroundMode: 'image',
  backgroundColor: '#2e3440',
  backgroundColorEnd: '#485663',
  backgroundFit: 'cover',
  backgroundDim: 0,
  backgroundBlur: 0,
};

export const MAX_TILE_RADIUS = 64;
export const MIN_GROUP_FONT_SIZE = 10;
export const MAX_GROUP_FONT_SIZE = 32;
export const MAX_BACKGROUND_BLUR = 32;

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function isAppearanceSettings(value: unknown): value is AppearanceSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const settings = value as Record<string, unknown>;

  return (settings.theme === 'dark' || settings.theme === 'light' || settings.theme === 'system') &&
    isIntegerInRange(settings.tileRadius, 0, MAX_TILE_RADIUS) &&
    typeof settings.tileBorder === 'boolean' &&
    typeof settings.tileShadow === 'boolean' &&
    isIntegerInRange(settings.tileOpacity, 0, 100) &&
    (settings.previewBacking === undefined || isColor(settings.previewBacking)) &&
    (settings.faviconPosition === 'hidden' || settings.faviconPosition === 'left' || settings.faviconPosition === 'right') &&
    (settings.titlePosition === 'above' || settings.titlePosition === 'below') &&
    (settings.urlPosition === 'above' || settings.urlPosition === 'below') &&
    (settings.dialControls === 'always' || settings.dialControls === 'hover') &&
    (settings.groupFont === 'system' || settings.groupFont === 'serif' || settings.groupFont === 'monospace') &&
    isIntegerInRange(settings.groupFontSize, MIN_GROUP_FONT_SIZE, MAX_GROUP_FONT_SIZE) &&
    typeof settings.groupBold === 'boolean' &&
    (settings.groupBackground === undefined || isColor(settings.groupBackground)) &&
    (settings.activeGroupBackground === undefined || isColor(settings.activeGroupBackground)) &&
    (settings.backgroundMode === 'theme' || settings.backgroundMode === 'solid' || settings.backgroundMode === 'gradient' ||
      settings.backgroundMode === 'image') &&
    isColor(settings.backgroundColor) && isColor(settings.backgroundColorEnd) &&
    (settings.backgroundFit === 'cover' || settings.backgroundFit === 'contain' || settings.backgroundFit === 'stretch' ||
      settings.backgroundFit === 'center' || settings.backgroundFit === 'tile') &&
    isIntegerInRange(settings.backgroundDim, 0, 100) &&
    isIntegerInRange(settings.backgroundBlur, 0, MAX_BACKGROUND_BLUR);
}

export function resolveBackdrop(settings: AppearanceSettings, background?: string, groupBackground?: string) {
  const image = groupBackground ?? (settings.backgroundMode === 'image' ? background : undefined);
  const mode = groupBackground ? 'image' : settings.backgroundMode;
  return {
    image,
    color: mode === 'solid' || mode === 'gradient' ? settings.backgroundColor : undefined,
    gradientEnd: mode === 'gradient' ? settings.backgroundColorEnd : undefined,
  };
}

export function backgroundImageRect(
  fit: Exclude<AppearanceSettings['backgroundFit'], 'tile'>,
  frameWidth: number,
  frameHeight: number,
  imageWidth: number,
  imageHeight: number,
): [left: number, top: number, width: number, height: number] {
  if (fit === 'stretch') return [0, 0, frameWidth, frameHeight];
  const scale = fit === 'center' ? 1 :
    fit === 'contain' ? Math.min(frameWidth / imageWidth, frameHeight / imageHeight) :
    Math.max(frameWidth / imageWidth, frameHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return [(frameWidth - width) / 2, (frameHeight - height) / 2, width, height];
}
