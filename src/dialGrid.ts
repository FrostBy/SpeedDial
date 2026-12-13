import { DEFAULT_LAYOUT, type LayoutSettings } from './layout.ts';

export function freeDialSlots(dialCount: number, columns: number): number {
  return dialCount === 0 ? columns : (columns - dialCount % columns) % columns;
}

export function dialGridMetrics(width: number, layout = DEFAULT_LAYOUT) {
  const { mode, tileWidth, columnGap } = layout;
  const columns = mode === 'auto' || layout.columns === undefined
    ? Math.max(1, Math.floor((width + columnGap) / (tileWidth + columnGap)))
    : layout.columns;
  return {
    columns,
    columnWidth: mode === 'manual' ? tileWidth : Math.max(1, (width - (columns - 1) * columnGap) / columns),
  };
}

export function horizontalDialRows(height: number, cardHeight: number, rowGap: number): number {
  return cardHeight > 0 ? Math.max(1, Math.floor((height + rowGap) / (cardHeight + rowGap))) : 1;
}

export function layoutContentWidth(viewportWidth: number, layout: LayoutSettings): number {
  const width = layout.widthUnit === 'px' ? Math.min(viewportWidth, layout.width)
    : layout.widthUnit === '%' ? viewportWidth * layout.width / 100
      : viewportWidth;
  const padding = Math.max(0, Math.min(layout.paddingSide ?? layout.columnGap, (width - 1) / 2));
  return width - padding * 2;
}
