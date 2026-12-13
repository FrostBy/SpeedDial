import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { DEFAULT_APPEARANCE, type AppearanceSettings } from '../../src/appearance';
import { t } from '../../src/i18n';
import {
  DEFAULT_LABELS, DEFAULT_URL_LABELS, type LabelAppearance,
  getLabelAppearance, LABEL_SIZE_MAX, LABEL_SIZE_MIN, type LabelPhoto,
} from '../../src/labels';
import type { SpeedDialData } from '../../src/speedDial';
import type { SettingsProps } from '../../src/settingsDraft';
import { SizeField } from '../options/controls';
import './labels.scss';

const photos = new WeakMap<HTMLElement, LabelPhoto>();
const labelUpdates = new Set<() => void>();
let resizeObserver: ResizeObserver | undefined;
let animationFrame: number | undefined;

function queueLabelUpdates() {
  if (animationFrame !== undefined) return;
  animationFrame = requestAnimationFrame(() => {
    animationFrame = undefined;
    labelUpdates.forEach((update) => update());
  });
}

function observeLabel(label: HTMLElement, update: () => void) {
  if (!resizeObserver) {
    resizeObserver = new ResizeObserver(queueLabelUpdates);
    resizeObserver.observe(document.documentElement);
    window.addEventListener('resize', queueLabelUpdates);
    document.addEventListener('scroll', queueLabelUpdates, { capture: true, passive: true });
    document.addEventListener('load', queueLabelUpdates, true);
  }
  labelUpdates.add(update);
  resizeObserver.observe(label);
  queueLabelUpdates();
  return () => {
    labelUpdates.delete(update);
    resizeObserver?.unobserve(label);
    if (labelUpdates.size) return;
    resizeObserver?.disconnect();
    resizeObserver = undefined;
    window.removeEventListener('resize', queueLabelUpdates);
    document.removeEventListener('scroll', queueLabelUpdates, true);
    document.removeEventListener('load', queueLabelUpdates, true);
  };
}

export function updateLabelBackdrop(frame: HTMLElement, photo: LabelPhoto) {
  photos.set(frame, photo);
  queueLabelUpdates();
}

type LabelStyle = NonNullable<SpeedDialData['labels']>;
type SettingsField = 'labels' | 'urlLabels';
type LabelPosition = AppearanceSettings['titlePosition'];

export function DialLabels({
  title, url, position, appearance, labels = DEFAULT_LABELS, urlLabels = DEFAULT_URL_LABELS,
}: {
  title: string;
  url: string;
  position: LabelPosition;
  appearance: AppearanceSettings;
  labels?: SpeedDialData['labels'];
  urlLabels?: SpeedDialData['urlLabels'];
}) {
  const showTitle = labels.visible && appearance.titlePosition === position;
  const showUrl = urlLabels.visible && appearance.urlPosition === position;
  if (!showTitle && !showUrl) return null;

  return (
    <div class="dial-caption" data-position={position}>
      {showTitle && <CaptionLine text={title} className="dial-title" style={labels} />}
      {showUrl && <CaptionLine text={url} className="dial-url" style={urlLabels} tooltip={url} />}
    </div>
  );
}

function CaptionLine({ text, className, style, tooltip }: {
  text: string;
  className: string;
  style: LabelStyle;
  tooltip?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [appearance, setAppearance] = useState<LabelAppearance>();
  const { size, color, bold } = style;

  useLayoutEffect(() => {
    const label = ref.current;
    if (!label || color !== 'auto') return;
    const frame = label.closest('.workspace')?.querySelector<HTMLElement>('.dial-backdrop');
    if (!frame) return;

    return observeLabel(label, () => {
      const photo = photos.get(frame);
      if (!photo) return;
      const next = getLabelAppearance(photo, frame.getBoundingClientRect(), label.getBoundingClientRect());
      setAppearance((current) => current?.color === next.color && current.backing === next.backing ? current : next);
    });
  }, [color]);

  useLayoutEffect(() => {
    if (color === 'auto') queueLabelUpdates();
  });

  const backing = color === 'auto' && appearance?.backing ? (appearance.color === '#ffffff' ? 'dark' : 'light') : undefined;

  return (
    <span ref={ref} class={className} title={tooltip} data-backing={backing} style={{
      color: color === 'auto' ? appearance?.color : color,
      fontSize: `${size}px`,
      fontWeight: bold === undefined ? undefined : bold ? 600 : 400,
    }}>
      {text}
    </span>
  );
}

function LabelFields({ title, name, style, position, onStyleChange, onPositionChange }: {
  title: string;
  name: SettingsField;
  style: LabelStyle;
  position: LabelPosition;
  onStyleChange: (patch: Partial<LabelStyle>) => void;
  onPositionChange: (position: LabelPosition) => void;
}) {
  const previousColor = useRef('#ffffff');
  const automatic = style.color === 'auto';
  const swatchColor = automatic ? previousColor.current : style.color;

  return (
    <fieldset>
      <legend>{title}</legend>
      <label class="checkbox-label">
        <input type="checkbox" checked={style.visible} onChange={(event) => onStyleChange({ visible: event.currentTarget.checked })} />
        {t('Show', 'Показывать')}
      </label>
      {style.visible && (
        <>
          <label>
            {t('Position', 'Положение')}
            <select value={position} onChange={(event) => onPositionChange(event.currentTarget.value === 'above' ? 'above' : 'below')}>
              <option value="above">{t('Above tile', 'Над плиткой')}</option>
              <option value="below">{t('Below tile', 'Под плиткой')}</option>
            </select>
          </label>
          <SizeField label={t('Text size, px', 'Размер текста, пиксели')} name={`${name}-size`} value={style.size} min={LABEL_SIZE_MIN}
            max={LABEL_SIZE_MAX} onChange={(size) => onStyleChange({ size })} />
          <label class="checkbox-label">
            <input type="checkbox" checked={style.bold ?? (name === 'labels')}
              onChange={(event) => onStyleChange({ bold: event.currentTarget.checked })} />
            {t('Bold', 'Жирный шрифт')}
          </label>
          <label class="checkbox-label">
            <input type="checkbox" checked={automatic} onChange={(event) => {
              previousColor.current = swatchColor;
              onStyleChange({ color: event.currentTarget.checked ? 'auto' : swatchColor });
            }} />
            {t('Adjust color to background', 'Подбирать цвет по фону')}
          </label>
          <label>
            {t('Text color', 'Цвет текста')}
            <input type="color" value={swatchColor}
              onClick={() => { if (automatic) onStyleChange({ color: swatchColor }); }}
              onInput={(event) => onStyleChange({ color: event.currentTarget.value })} />
          </label>
        </>
      )}
    </fieldset>
  );
}

export function LabelSettings({ data, onChange }: SettingsProps) {
  const labels = data.labels ?? DEFAULT_LABELS;
  const urlLabels = data.urlLabels ?? DEFAULT_URL_LABELS;
  const appearance = data.appearance ?? DEFAULT_APPEARANCE;

  return (
    <div class="label-settings-fields appearance-fields">
      <LabelFields title={t('Title', 'Название')} name="labels" style={labels} position={appearance.titlePosition}
        onStyleChange={(patch) => onChange({ ...data, labels: { ...labels, ...patch } })}
        onPositionChange={(titlePosition) => onChange({ ...data, appearance: { ...appearance, titlePosition } })} />
      <LabelFields title={t('Site address', 'Адрес сайта')} name="urlLabels" style={urlLabels} position={appearance.urlPosition}
        onStyleChange={(patch) => onChange({ ...data, urlLabels: { ...urlLabels, ...patch } })}
        onPositionChange={(urlPosition) => onChange({ ...data, appearance: { ...appearance, urlPosition } })} />
    </div>
  );
}
