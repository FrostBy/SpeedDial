export const LAYOUT_MODES = ['auto', 'fixed', 'manual'] as const;
export const WIDTH_UNITS = ['px', '%', 'full'] as const;
export const ALIGNMENTS = ['left', 'center', 'right'] as const;
export const SCROLL_DIRECTIONS = ['vertical', 'horizontal'] as const;
export const TILE_RATIOS = ['16:10', '16:9', '4:3', '1:1', 'custom'] as const;

export const MAX_COLUMNS = 100;
export const MAX_CONTAINER_WIDTH = 7680;
export const MAX_SPACING = 512;
export const MIN_TILE_WIDTH = 48;
export const MAX_TILE_WIDTH = 1024;
export const MAX_RATIO_PART = 100;

export interface LayoutSettings {
  mode: typeof LAYOUT_MODES[number];
  columns?: number;
  widthUnit: typeof WIDTH_UNITS[number];
  width: number;
  paddingTop: number;
  paddingSide?: number;
  alignment: typeof ALIGNMENTS[number];
  scroll: typeof SCROLL_DIRECTIONS[number];
  columnGap: number;
  rowGap: number;
  placeholders: boolean;
  tileWidth: number;
  ratio: typeof TILE_RATIOS[number];
  ratioWidth: number;
  ratioHeight: number;
}

export const DEFAULT_LAYOUT: LayoutSettings = {
  mode: 'auto',
  widthUnit: 'px',
  width: 1200,
  paddingTop: 18,
  alignment: 'center',
  scroll: 'vertical',
  columnGap: 16,
  rowGap: 16,
  placeholders: true,
  tileWidth: 158,
  ratio: '16:10',
  ratioWidth: 16,
  ratioHeight: 10,
};

function isChoice<T extends string>(value: unknown, choices: readonly T[]): value is T {
  return typeof value === 'string' && choices.some((choice) => choice === value);
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function isLayoutSettings(value: unknown): value is LayoutSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const layout = value as Record<string, unknown>;
  return isChoice(layout.mode, LAYOUT_MODES) &&
    (layout.mode === 'auto' && layout.columns === undefined || isIntegerInRange(layout.columns, 1, MAX_COLUMNS)) &&
    isChoice(layout.widthUnit, WIDTH_UNITS) &&
    isIntegerInRange(layout.width, 1, layout.widthUnit === '%' ? 100 : MAX_CONTAINER_WIDTH) &&
    isIntegerInRange(layout.paddingTop, 0, MAX_SPACING) &&
    (layout.paddingSide === undefined || isIntegerInRange(layout.paddingSide, 0, MAX_SPACING)) &&
    isChoice(layout.alignment, ALIGNMENTS) && isChoice(layout.scroll, SCROLL_DIRECTIONS) &&
    isIntegerInRange(layout.columnGap, 0, MAX_SPACING) && isIntegerInRange(layout.rowGap, 0, MAX_SPACING) &&
    typeof layout.placeholders === 'boolean' &&
    isIntegerInRange(layout.tileWidth, MIN_TILE_WIDTH, MAX_TILE_WIDTH) &&
    isChoice(layout.ratio, TILE_RATIOS) &&
    isIntegerInRange(layout.ratioWidth, 1, MAX_RATIO_PART) && isIntegerInRange(layout.ratioHeight, 1, MAX_RATIO_PART);
}
