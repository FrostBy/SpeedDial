import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  DEFAULT_APPEARANCE, MAX_BACKGROUND_BLUR, MAX_GROUP_FONT_SIZE, MAX_TILE_RADIUS,
  MIN_GROUP_FONT_SIZE, type AppearanceSettings,
} from '../../src/appearance';
import { t } from '../../src/i18n';
import type { SettingsProps } from '../../src/settingsDraft';
import { isRasterDataUrl, withDefaultGroup } from '../../src/speedDial';
import { SizeField } from '../options/controls';
import { LabelSettings } from './Labels';

const faviconChoices = { hidden: ['Hide', 'Скрыть'], left: ['Bottom left', 'Снизу слева'], right: ['Bottom right', 'Снизу справа'] } as const;
const controlChoices = { always: ['Always', 'Всегда'], hover: ['On hover or focus', 'При наведении или фокусе'] } as const;
const fontChoices = { system: ['System', 'Системный'], serif: ['Serif', 'С засечками'], monospace: ['Monospace', 'Моноширинный'] } as const;
const backgroundChoices = {
  theme: ['Theme color', 'Цвет темы'], solid: ['Solid color', 'Сплошной цвет'], gradient: ['Gradient', 'Градиент'], image: ['Image', 'Изображение'],
} as const;
const fitChoices = {
  cover: ['Fill', 'Заполнить'], contain: ['Fit', 'Вместить'], stretch: ['Stretch', 'Растянуть'], center: ['Center', 'По центру'], tile: ['Tile', 'Повторять'],
} as const;
const backgroundErrors = {
  groupRemoved: ['This group was deleted. Choose another background.', 'Эта группа была удалена. Выберите другой фон.'],
  format: ['Choose a PNG, JPEG, WebP or GIF image.', 'Выберите изображение в формате PNG, JPEG, WebP или GIF.'],
  unreadable: ['Could not open the selected image.', 'Не удалось открыть выбранное изображение.'],
} as const;

function Choice<Value extends string>({ label, value, options, onChange }: {
  label: string;
  value: Value;
  options: Record<Value, readonly [string, string]>;
  onChange: (value: Value) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(event.currentTarget.value as Value)}>
        {Object.keys(options).map((id) => {
          const [en, ru] = options[id as Value];
          return <option key={id} value={id}>{t(en, ru)}</option>;
        })}
      </select>
    </label>
  );
}

function OptionalColor({ label, value, fallback, theme, onChange }: {
  label: string;
  value?: string;
  fallback: '--surface' | '--selected';
  theme: AppearanceSettings['theme'];
  onChange: (value: string | undefined) => void;
}) {
  function readThemeColor() {
    return getComputedStyle(document.documentElement).getPropertyValue(fallback).trim();
  }

  const [themeColor, setThemeColor] = useState(readThemeColor);
  const previousColor = useRef<string>(undefined);
  const color = value ?? themeColor;

  useLayoutEffect(() => {
    let active = true;
    const update = () => { if (active) setThemeColor(readThemeColor()); };
    // The parent applies the theme in its layout effect.
    queueMicrotask(update);
    const preference = theme === 'system' ? matchMedia('(prefers-color-scheme: light)') : undefined;
    preference?.addEventListener('change', update);
    return () => {
      active = false;
      preference?.removeEventListener('change', update);
    };
  }, [fallback, theme]);

  return (
    <div class="appearance-optional-color">
      <label class="checkbox-label">
        <input type="checkbox" checked={value !== undefined} onChange={(event) => {
          if (value) previousColor.current = value;
          onChange(event.currentTarget.checked ? previousColor.current ?? readThemeColor() : undefined);
        }} />
        {label}
      </label>
      <input type="color" aria-label={label} value={color}
        onClick={() => { if (!value) onChange(readThemeColor()); }}
        onInput={(event) => onChange(event.currentTarget.value)} />
    </div>
  );
}

type AppearanceFieldsProps = {
  appearance: AppearanceSettings;
  onAppearanceChange: (patch: Partial<AppearanceSettings>) => void;
};

function TileFields({ appearance, onAppearanceChange }: AppearanceFieldsProps) {
  return (
    <div class="options-block appearance-fields">
      <SizeField label={t('Corner radius, px', 'Скругление, пиксели')} name="tileRadius" value={appearance.tileRadius} min={0} max={MAX_TILE_RADIUS}
        onChange={(tileRadius) => onAppearanceChange({ tileRadius })} />
      <SizeField label={t('Opacity, %', 'Непрозрачность, %')} name="tileOpacity" value={appearance.tileOpacity} min={0} max={100}
        onChange={(tileOpacity) => onAppearanceChange({ tileOpacity })} />
      <label class="checkbox-label">
        <input type="checkbox" checked={appearance.tileBorder}
          onChange={(event) => onAppearanceChange({ tileBorder: event.currentTarget.checked })} />
        {t('Tile border', 'Рамка плитки')}
      </label>
      <label class="checkbox-label">
        <input type="checkbox" checked={appearance.tileShadow}
          onChange={(event) => onAppearanceChange({ tileShadow: event.currentTarget.checked })} />
        {t('Tile shadow', 'Тень плитки')}
      </label>
      <OptionalColor label={t('Custom preview background color', 'Свой цвет подложки превью')} value={appearance.previewBacking} fallback="--surface" theme={appearance.theme}
        onChange={(previewBacking) => onAppearanceChange({ previewBacking })} />
      <Choice label={t('Site icon', 'Значок сайта')} value={appearance.faviconPosition} options={faviconChoices}
        onChange={(faviconPosition) => onAppearanceChange({ faviconPosition })} />
      <Choice label={t('Edit button', 'Кнопка редактирования')} value={appearance.dialControls} options={controlChoices}
        onChange={(dialControls) => onAppearanceChange({ dialControls })} />
    </div>
  );
}

function GroupFields({ appearance, onAppearanceChange }: AppearanceFieldsProps) {
  return (
    <div class="options-block appearance-fields">
      <Choice label={t('Font', 'Шрифт')} value={appearance.groupFont} options={fontChoices}
        onChange={(groupFont) => onAppearanceChange({ groupFont })} />
      <SizeField label={t('Font size, px', 'Размер шрифта, пиксели')} name="groupFontSize" value={appearance.groupFontSize}
        min={MIN_GROUP_FONT_SIZE} max={MAX_GROUP_FONT_SIZE} onChange={(groupFontSize) => onAppearanceChange({ groupFontSize })} />
      <label class="checkbox-label">
        <input type="checkbox" checked={appearance.groupBold}
          onChange={(event) => onAppearanceChange({ groupBold: event.currentTarget.checked })} />
        {t('Bold', 'Жирный шрифт')}
      </label>
      <OptionalColor label={t('Custom group background', 'Свой фон группы')} value={appearance.groupBackground} fallback="--surface" theme={appearance.theme}
        onChange={(groupBackground) => onAppearanceChange({ groupBackground })} />
      <OptionalColor label={t('Custom selected group background', 'Свой фон выбранной группы')} value={appearance.activeGroupBackground} fallback="--selected" theme={appearance.theme}
        onChange={(activeGroupBackground) => onAppearanceChange({ activeGroupBackground })} />
    </div>
  );
}

type BackgroundFieldsProps = SettingsProps & AppearanceFieldsProps & {
  groupId?: string;
  onGroupChange: (id?: string) => void;
};

function BackgroundFields({ data, onChange, onInvalid, appearance, onAppearanceChange, groupId, onGroupChange }: BackgroundFieldsProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<keyof typeof backgroundErrors>();
  const latest = useRef({ data, onChange, onInvalid });
  const mounted = useRef(true);
  latest.current = { data, onChange, onInvalid };

  useLayoutEffect(() => () => { mounted.current = false; }, []);

  const groups = withDefaultGroup(data.groups);
  const group = groups.find((candidate) => candidate.id === groupId);
  const background = group ? group.background : data.background;
  const mode = appearance.backgroundMode;
  const hasVisibleImage = background !== undefined && (group !== undefined || mode === 'image');
  const errorMessage = error && backgroundErrors[error];

  function updateImage(background?: string) {
    const { data, onChange } = latest.current;
    if (group) {
      const currentGroups = withDefaultGroup(data.groups);
      if (!currentGroups.some((candidate) => candidate.id === group.id)) {
        setError('groupRemoved');
        return;
      }
      onChange({
        ...data,
        groups: currentGroups.map((candidate) => candidate.id === group.id ? { ...candidate, background } : candidate),
      });
      return;
    }
    const currentAppearance = data.appearance ?? DEFAULT_APPEARANCE;
    onChange({
      ...data,
      background,
      appearance: background ? { ...currentAppearance, backgroundMode: 'image' } : currentAppearance,
    });
  }

  async function chooseImage(file: File) {
    setLoading(true);
    onInvalid?.(true);
    setError(undefined);
    try {
      const imageData = await readFile(file);
      if (!mounted.current) return;
      if (!isRasterDataUrl(imageData)) {
        setError('format');
        return;
      }
      const image = new Image();
      image.src = imageData;
      await image.decode();
      if (mounted.current) updateImage(imageData);
    } catch {
      if (mounted.current) setError('unreadable');
    } finally {
      if (mounted.current) {
        setLoading(false);
        latest.current.onInvalid?.(false);
      }
    }
  }

  return (
    <fieldset class="options-block appearance-fields background-fields" aria-label={t('New tab background', 'Фон новой вкладки')}
      disabled={loading} aria-busy={loading}>
      <label>
        {t('Apply to', 'Куда применить')}
        <select value={group?.id ?? ''} onChange={(event) => {
          setError(undefined);
          onGroupChange(event.currentTarget.value || undefined);
        }}>
          <option value="">{t('Shared background', 'Общий фон')}</option>
          {groups.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
        </select>
      </label>

      {!group && (
        <>
          <Choice label={t('Background type', 'Вид фона')} value={mode} options={backgroundChoices}
            onChange={(backgroundMode) => onAppearanceChange({ backgroundMode })} />
          {(mode === 'solid' || mode === 'gradient') && (
            <label>
              {mode === 'solid' ? t('Background color', 'Цвет фона') : t('Gradient start', 'Начало градиента')}
              <input type="color" value={appearance.backgroundColor}
                onInput={(event) => onAppearanceChange({ backgroundColor: event.currentTarget.value })} />
            </label>
          )}
          {mode === 'gradient' && (
            <label>
              {t('Gradient end', 'Конец градиента')}
              <input type="color" value={appearance.backgroundColorEnd}
                onInput={(event) => onAppearanceChange({ backgroundColorEnd: event.currentTarget.value })} />
            </label>
          )}
        </>
      )}

      {group && !background && <p class="muted">{t('This group uses the shared background.', 'Группа использует общий фон.')}</p>}
      {!group && mode === 'image' && !background && <p class="muted">{t('The theme color is used until you select an image.', 'Пока изображение не выбрано, используется цвет темы.')}</p>}
      {!group && background && mode !== 'image' && <p class="muted">{t('The selected image is used in Image mode.', 'Выбранное изображение используется в режиме «Изображение».')}</p>}
      <div class="actions">
        <label class={`button secondary file-button${loading ? ' disabled' : ''}`}>
          {loading ? t('Opening image…', 'Открываем изображение…') : background
            ? t('Replace image', 'Заменить изображение') : t('Choose image', 'Выбрать изображение')}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={loading} onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void chooseImage(file);
          }} />
        </label>
        {background && (
          <button type="button" class="button secondary" onClick={() => {
            setError(undefined);
            updateImage();
          }}>
            {group ? t('Use shared background', 'Использовать общий фон') : t('Remove image', 'Убрать изображение')}
          </button>
        )}
      </div>
      {errorMessage && <p class="form-error" role="alert">{t(errorMessage[0], errorMessage[1])}</p>}

      {hasVisibleImage && (
        <Choice label={t('Image fit', 'Размещение изображения')} value={appearance.backgroundFit} options={fitChoices}
          onChange={(backgroundFit) => onAppearanceChange({ backgroundFit })} />
      )}
      {(!group || hasVisibleImage) && (
        <SizeField label={t('Dimming, %', 'Затемнение, %')} name="backgroundDim" value={appearance.backgroundDim} min={0} max={100}
          onChange={(backgroundDim) => onAppearanceChange({ backgroundDim })} />
      )}
      {hasVisibleImage && (
        <SizeField label={t('Blur, px', 'Размытие, пиксели')} name="backgroundBlur" value={appearance.backgroundBlur}
          min={0} max={MAX_BACKGROUND_BLUR} onChange={(backgroundBlur) => onAppearanceChange({ backgroundBlur })} />
      )}
      {group && hasVisibleImage && <p class="muted">{t('Image fit, dimming and blur apply to all groups.', 'Размещение, затемнение и размытие общие для всех групп.')}</p>}
    </fieldset>
  );
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function AppearancePanel(props: SettingsProps & {
  section: 'tiles' | 'labels' | 'groups' | 'background';
  groupId?: string;
  onGroupChange: (id?: string) => void;
}) {
  const { data, onChange, section } = props;
  const appearance = data.appearance ?? DEFAULT_APPEARANCE;
  const fields = {
    appearance,
    onAppearanceChange: (patch: Partial<AppearanceSettings>) => onChange({ ...data, appearance: { ...appearance, ...patch } }),
  };
  if (section === 'tiles') return <TileFields {...fields} />;
  if (section === 'labels') return <LabelSettings {...props} />;
  if (section === 'groups') return <GroupFields {...fields} />;
  return <BackgroundFields {...props} {...fields} />;
}
