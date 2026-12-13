export interface PreviewSettings {
  delayMs?: number;
  width?: number;
  height?: number;
  quality?: number;
  newDialPreviewLocked?: boolean;
  newDialIntervalMinutes?: number;
}

export const DEFAULT_PREVIEW_CAPTURE = { delayMs: 3000, width: 480, height: 320, quality: 82 };
export const MAX_PREVIEW_DELAY_MS = 30_000;
export const MAX_PREVIEW_DIMENSION = 4096;

function isOptionalInteger(value: unknown, min: number, max: number): boolean {
  return value === undefined || (typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max);
}

export function isPreviewSettings(value: unknown): value is PreviewSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const settings = value as Record<keyof PreviewSettings, unknown>;
  return isOptionalInteger(settings.delayMs, 0, MAX_PREVIEW_DELAY_MS) &&
    isOptionalInteger(settings.width, 1, MAX_PREVIEW_DIMENSION) &&
    isOptionalInteger(settings.height, 1, MAX_PREVIEW_DIMENSION) &&
    isOptionalInteger(settings.quality, 0, 100) &&
    (settings.newDialPreviewLocked === undefined || typeof settings.newDialPreviewLocked === 'boolean') &&
    isOptionalInteger(settings.newDialIntervalMinutes, 1, Number.MAX_SAFE_INTEGER);
}
