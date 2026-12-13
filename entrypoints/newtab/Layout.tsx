import type { ComponentChildren, CSSProperties } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { dialGridMetrics, freeDialSlots, horizontalDialRows, layoutContentWidth } from '../../src/dialGrid';
import { t } from '../../src/i18n';
import {
  DEFAULT_LAYOUT, MAX_COLUMNS, MAX_CONTAINER_WIDTH, MAX_RATIO_PART,
  MAX_SPACING, MAX_TILE_WIDTH, MIN_TILE_WIDTH, type LayoutSettings,
} from '../../src/layout';
import type { SettingsProps } from '../../src/settingsDraft';
import { SizeField } from '../options/controls';
import { HomeIcon } from './HomeIcon';
import './layout.scss';

export function workspaceLayoutStyle(layout = DEFAULT_LAYOUT): CSSProperties {
  const width = layout.widthUnit === 'px' ? `min(${layout.width}px, 100%)`
    : layout.widthUnit === '%' ? `${layout.width}%`
      : '100%';
  const padding = layout.paddingSide ?? layout.columnGap;
  return {
    width,
    maxWidth: 'none',
    paddingTop: `${layout.paddingTop}px`,
    paddingInline: `clamp(0px, calc(${width} / 2 - 0.5px), ${padding}px)`,
    marginInlineStart: layout.alignment === 'left' ? '0' : 'auto',
    marginInlineEnd: layout.alignment === 'right' ? '0' : 'auto',
  };
}

export function DialLayout({ layout = DEFAULT_LAYOUT, dialCount, children, onAdd, preview = false }: {
  layout?: LayoutSettings;
  dialCount: number;
  children: ComponentChildren;
  onAdd?: () => void;
  preview?: boolean;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, rows: 1 });
  const horizontal = layout.scroll === 'horizontal';
  const { columns, columnWidth } = dialGridMetrics(dimensions.width, layout);
  const rows = horizontal && dialCount ? dimensions.rows : 1;
  const renderedColumns = horizontal ? Math.max(columns, Math.ceil(dialCount / rows)) : columns;
  const gridWidth = renderedColumns * columnWidth + (renderedColumns - 1) * layout.columnGap;
  const canScroll = gridWidth > dimensions.width + 0.5;
  const slots = (onAdd || preview) && layout.placeholders ? freeDialSlots(dialCount, horizontal && dialCount ? rows : columns) : 0;

  useLayoutEffect(() => {
    const viewport = viewportRef.current!;
    const card = horizontal ? viewport.querySelector<HTMLElement>('.dial-card') : null;
    const frame = preview ? viewport.closest<HTMLElement>('.live-preview-page') : null;
    const previewContent = preview ? viewport.closest<HTMLElement>('.live-preview-content') : null;

    function measure() {
      const bounds = viewport.getBoundingClientRect();
      const frameBounds = frame?.getBoundingClientRect();
      const scale = frameBounds && frame ? frameBounds.width / frame.offsetWidth || 1 : 1;
      const height = frameBounds ? (frameBounds.bottom - bounds.top) / scale + (previewContent?.scrollTop ?? 0) - 28
        : window.innerHeight - bounds.top - window.scrollY - 28;
      const width = bounds.width / scale;
      const rows = card ? horizontalDialRows(height, card.getBoundingClientRect().height / scale, layout.rowGap) : 1;
      setDimensions((previous) => Math.abs(previous.width - width) < 0.01 && previous.rows === rows
        ? previous
        : { width, rows });
    }

    let animationFrame: number | undefined;
    const observer = new ResizeObserver(() => {
      if (animationFrame !== undefined) return;
      animationFrame = requestAnimationFrame(() => {
        animationFrame = undefined;
        measure();
      });
    });
    observer.observe(viewport);
    if (frame) observer.observe(frame);
    if (card) observer.observe(card);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      if (animationFrame !== undefined) cancelAnimationFrame(animationFrame);
      window.removeEventListener('resize', measure);
    };
  }, [children, horizontal, layout.rowGap, preview]);

  return (
    <div
      class="dial-grid-viewport"
      ref={viewportRef}
      data-horizontal={horizontal ? '' : undefined}
      data-overflow={canScroll ? '' : undefined}
      tabIndex={canScroll ? 0 : undefined}
      role={canScroll ? 'region' : undefined}
      aria-label={canScroll ? t('Tiles', 'Плитки') : undefined}
      style={{
        '--dial-columns': columns,
        '--dial-column-width': `${columnWidth}px`,
        '--dial-rows': rows,
        '--dial-column-gap': `${layout.columnGap}px`,
        '--dial-row-gap': `${layout.rowGap}px`,
        '--dial-aspect-ratio': layout.ratio === 'custom'
          ? `${layout.ratioWidth} / ${layout.ratioHeight}`
          : layout.ratio.replace(':', ' / '),
      }}
    >
      <ul class="dial-grid">
        {children}
        {Array.from({ length: slots }, (_, index) => (
          <li key={`empty-${index}`} class="dial-slot">
            {preview ? <span class="dial-placeholder" aria-hidden="true"><HomeIcon name="plus" /></span> : (
              <button type="button" class="dial-placeholder" aria-label={t('Add link', 'Добавить ссылку')} tabIndex={index === 0 ? 0 : -1} onClick={onAdd}>
                <HomeIcon name="plus" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LayoutSettingsPanel({ data, onChange }: SettingsProps) {
  const layout = data.layout ?? DEFAULT_LAYOUT;
  const [widthDrafts, setWidthDrafts] = useState<Partial<Record<'px' | '%', number>>>({});
  const widthKey = `${layout.widthUnit}:${layout.width}`;
  const expectedWidth = useRef(widthKey);

  useLayoutEffect(() => {
    if (expectedWidth.current === widthKey) return;
    expectedWidth.current = widthKey;
    setWidthDrafts({});
  }, [widthKey]);

  function update(patch: Partial<LayoutSettings>) {
    const next = { ...layout, ...patch };
    expectedWidth.current = `${next.widthUnit}:${next.width}`;
    onChange({ ...data, layout: next });
  }

  function widthIn(unit: 'px' | '%') {
    return layout.widthUnit === unit ? layout.width : widthDrafts[unit] ?? (unit === '%' ? 100 : DEFAULT_LAYOUT.width);
  }

  function changeWidthUnit(widthUnit: LayoutSettings['widthUnit']) {
    if (layout.widthUnit !== 'full') {
      setWidthDrafts({ ...widthDrafts, [layout.widthUnit]: layout.width });
    }
    update({ widthUnit, width: widthUnit === 'full' ? layout.width : widthIn(widthUnit) });
  }

  function changeMode(mode: LayoutSettings['mode']) {
    if (mode === 'auto' || layout.columns !== undefined) {
      update({ mode });
      return;
    }
    const width = layoutContentWidth(document.documentElement.clientWidth, layout);
    const { columns } = dialGridMetrics(width, layout);
    update({ mode, columns: Math.min(columns, MAX_COLUMNS) });
  }

  return (
    <div class="layout-settings-fields">
      <fieldset>
        <legend>{t('Container', 'Контейнер')}</legend>
        <label>
          {t('Width unit', 'Единица ширины')}
          <select name="widthUnit" value={layout.widthUnit}
            onChange={(event) => changeWidthUnit(event.currentTarget.value as LayoutSettings['widthUnit'])}>
            <option value="px">{t('Pixels', 'Пиксели')}</option>
            <option value="%">{t('Percent', 'Проценты')}</option>
            <option value="full">{t('Full width', 'Вся ширина')}</option>
          </select>
        </label>
        <div hidden={layout.widthUnit !== 'px'}>
          <SizeField label={t('Width, px', 'Ширина, px')} name="width" min={1} max={MAX_CONTAINER_WIDTH} value={widthIn('px')}
            onChange={(width) => update({ width })} />
        </div>
        <div hidden={layout.widthUnit !== '%'}>
          <SizeField label={t('Width, %', 'Ширина, %')} name="widthPercent" min={1} max={100} value={widthIn('%')}
            onChange={(width) => update({ width })} />
        </div>
        <label>
          {t('Alignment', 'Выравнивание')}
          <select name="alignment" value={layout.alignment}
            onChange={(event) => update({ alignment: event.currentTarget.value as LayoutSettings['alignment'] })}>
            <option value="left">{t('Left', 'Слева')}</option>
            <option value="center">{t('Center', 'По центру')}</option>
            <option value="right">{t('Right', 'Справа')}</option>
          </select>
        </label>
        <SizeField label={t('Top padding, px', 'Отступ сверху, px')} name="paddingTop" min={0} max={MAX_SPACING} value={layout.paddingTop}
          onChange={(paddingTop) => update({ paddingTop })} />
        <label class="checkbox-label">
          <input type="checkbox" checked={layout.paddingSide === undefined} onChange={(event) => update({
            paddingSide: event.currentTarget.checked ? undefined : layout.columnGap,
          })} />
          {t('Automatic side padding', 'Автоматические боковые отступы')}
        </label>
        {layout.paddingSide !== undefined && (
          <SizeField label={t('Side padding, px', 'Отступ по бокам, px')} name="paddingSide" min={0} max={MAX_SPACING} value={layout.paddingSide}
            onChange={(paddingSide) => update({ paddingSide })} />
        )}
        <label>
          {t('Scrolling', 'Прокрутка')}
          <select name="scroll" value={layout.scroll}
            onChange={(event) => update({ scroll: event.currentTarget.value as LayoutSettings['scroll'] })}>
            <option value="vertical">{t('Vertical', 'Вертикальная')}</option>
            <option value="horizontal">{t('Horizontal', 'Горизонтальная')}</option>
          </select>
        </label>
      </fieldset>
      <fieldset>
        <legend>{t('Tiles', 'Плитки')}</legend>
        <label>
          {t('Grid mode', 'Режим сетки')}
          <select name="mode" value={layout.mode} onChange={(event) => changeMode(event.currentTarget.value as LayoutSettings['mode'])}>
            <option value="auto">{t('Automatic by tile width', 'Авто по ширине плитки')}</option>
            <option value="fixed">{t('Fixed column count', 'Фиксированное число столбцов')}</option>
            <option value="manual">{t('Manual count and width', 'Вручную, число и ширина')}</option>
          </select>
        </label>
        {layout.columns !== undefined && (
          <div hidden={layout.mode === 'auto'}>
            <SizeField label={t('Column count', 'Число столбцов')} name="columns" min={1} max={MAX_COLUMNS} value={layout.columns}
              onChange={(columns) => update({ columns })} />
          </div>
        )}
        <div hidden={layout.mode === 'fixed'}>
          <SizeField label={layout.mode === 'auto' ? t('Target tile width, px', 'Желаемая ширина плитки, px') : t('Tile width, px', 'Ширина плитки, px')} name="tileWidth"
            min={MIN_TILE_WIDTH} max={MAX_TILE_WIDTH} value={layout.tileWidth} onChange={(tileWidth) => update({ tileWidth })} />
        </div>
        <label>
          {t('Aspect ratio', 'Пропорции')}
          <select name="ratio" value={layout.ratio}
            onChange={(event) => update({ ratio: event.currentTarget.value as LayoutSettings['ratio'] })}>
            <option>16:10</option><option>16:9</option><option>4:3</option><option>1:1</option>
            <option value="custom">{t('Custom', 'Свои')}</option>
          </select>
        </label>
        <div class="layout-settings-ratio" hidden={layout.ratio !== 'custom'}>
          <SizeField label={t('Width ratio', 'Доли ширины')} name="ratioWidth" min={1} max={MAX_RATIO_PART} value={layout.ratioWidth}
            onChange={(ratioWidth) => update({ ratioWidth })} />
          <SizeField label={t('Height ratio', 'Доли высоты')} name="ratioHeight" min={1} max={MAX_RATIO_PART} value={layout.ratioHeight}
            onChange={(ratioHeight) => update({ ratioHeight })} />
        </div>
        <SizeField label={t('Column gap, px', 'Зазор по ширине, px')} name="columnGap" min={0} max={MAX_SPACING} value={layout.columnGap}
          onChange={(columnGap) => update({ columnGap })} />
        <SizeField label={t('Row gap, px', 'Зазор по высоте, px')} name="rowGap" min={0} max={MAX_SPACING} value={layout.rowGap}
          onChange={(rowGap) => update({ rowGap })} />
        <label class="checkbox-label">
          <input type="checkbox" name="placeholders" checked={layout.placeholders}
            onChange={(event) => update({ placeholders: event.currentTarget.checked })} />
          {t('Show add-link tiles', 'Показывать плитки добавления')}
        </label>
      </fieldset>
    </div>
  );
}
