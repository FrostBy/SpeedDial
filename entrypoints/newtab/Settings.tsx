import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { t } from '../../src/i18n';
import { hasPreviewPermission, previewAccessCheckFailed, previewAccessRestricted } from '../../src/previewCapture';
import {
  DEFAULT_PREVIEW_CAPTURE, MAX_PREVIEW_DELAY_MS, MAX_PREVIEW_DIMENSION,
  type PreviewSettings as PreviewPreferences,
} from '../../src/previewSettings';
import type { SettingsProps } from '../../src/settingsDraft';
import type { SpeedDialData } from '../../src/speedDial';
import { PreviewTools } from './PreviewTools';

const captureFields = [
  { name: 'delayMs', labels: ['Delay after loading (ms)', 'Задержка после загрузки, мс'], min: 0, max: MAX_PREVIEW_DELAY_MS },
  {
    name: 'width', labels: ['Maximum width (px)', 'Максимальная ширина, пикс.'],
    min: 1, max: MAX_PREVIEW_DIMENSION, sliderDefault: DEFAULT_PREVIEW_CAPTURE.width,
  },
  {
    name: 'height', labels: ['Maximum height (px)', 'Максимальная высота, пикс.'],
    min: 1, max: MAX_PREVIEW_DIMENSION, sliderDefault: DEFAULT_PREVIEW_CAPTURE.height,
  },
  { name: 'quality', labels: ['WebP quality (%)', 'Качество WebP, %'], min: 0, max: 100 },
] as const;

function OptionalNumber({ name, label, min, max, placeholder, value, sliderDefault, onChange }: {
  name: string;
  label: string;
  min: number;
  max: number;
  placeholder: string;
  value?: number;
  sliderDefault?: number;
  onChange: (value: number | undefined) => void;
}) {
  const [invalidText, setInvalidText] = useState<string>();

  return (
    <div class={sliderDefault === undefined ? undefined : 'settings-size'}>
      <label class="preview-field">
        {label}
        <input name={name} type="number" min={min} max={max} step="1" data-settings-size
          placeholder={placeholder} value={invalidText ?? value?.toString() ?? ''}
          onInput={({ currentTarget: input }) => {
            if (input.validity.valid) {
              setInvalidText(undefined);
              onChange(input.value ? input.valueAsNumber : undefined);
            } else {
              setInvalidText(input.value);
            }
          }} />
      </label>
      {sliderDefault !== undefined && (
        <input type="range" min={min} max={max} step="1" value={value ?? sliderDefault}
          aria-label={t(`${label} (slider)`, `${label} (ползунок)`)} onInput={({ currentTarget }) => {
            setInvalidText(undefined);
            onChange(currentTarget.valueAsNumber);
          }} />
      )}
    </div>
  );
}

export function PreviewSettings({ data, onChange, savedData, revision }: SettingsProps & {
  savedData?: SpeedDialData;
  revision?: number;
}) {
  const [permission, setPermission] = useState<boolean | 'failed'>();
  const permissionStatus = permission === false ? previewAccessRestricted()
    : permission === 'failed' ? previewAccessCheckFailed() : '';
  const settings = data.previewSettings ?? {};

  function changeSettings(patch: PreviewPreferences) {
    onChange({ ...data, previewSettings: { ...settings, ...patch } });
  }

  useEffect(() => {
    let active = true;

    function checkPermission() {
      void hasPreviewPermission().then((value) => {
        if (!active) return;
        setPermission(value);
      }, () => {
        if (!active) return;
        setPermission('failed');
      });
    }

    browser.permissions.onAdded.addListener(checkPermission);
    browser.permissions.onRemoved.addListener(checkPermission);
    checkPermission();

    return () => {
      active = false;
      browser.permissions.onAdded.removeListener(checkPermission);
      browser.permissions.onRemoved.removeListener(checkPermission);
    };
  }, []);

  return (
    <>
      <section class="options-block" key={revision} aria-labelledby="preview-parameters">
        <h3 id="preview-parameters">{t('Capture settings', 'Параметры снимков')}</h3>
        <label class="checkbox-label">
          <input type="checkbox" name="autoPreviewBlocked" checked={!!data.autoPreviewBlocked}
            aria-describedby="preview-pause-help" onChange={(event) => {
              onChange({ ...data, autoPreviewBlocked: event.currentTarget.checked });
            }} />
          {t('Pause automatic captures', 'Приостановить автоматические снимки')}
        </label>
        <p class="status" id="preview-pause-help">{t(
          'Pausing stops initial captures, scheduled refreshes, and batch refreshes. You can still capture a preview for an individual dial manually.',
          'Пауза останавливает первые снимки, обновления по расписанию и массовое обновление. Снимок отдельной плитки доступен вручную.',
        )}</p>
        <div class="preview-fields">
          {captureFields.map(({ labels, ...field }) => (
            <OptionalNumber key={field.name} {...field} label={t(labels[0], labels[1])}
              placeholder={String(DEFAULT_PREVIEW_CAPTURE[field.name])}
              value={settings[field.name]} onChange={(value) => changeSettings({ [field.name]: value })} />
          ))}
        </div>
        <h3>{t('New links', 'Новые ссылки')}</h3>
        <label class="checkbox-label">
          <input name="newDialPreviewLocked" type="checkbox" checked={!!settings.newDialPreviewLocked}
            aria-describedby="preview-lock-help" onChange={(event) => changeSettings({ newDialPreviewLocked: event.currentTarget.checked })} />
          {t('Lock previews for new links', 'Закреплять превью новых ссылок')}
        </label>
        <p class="status" id="preview-lock-help">{t(
          'SpeedDial skips the initial automatic capture and scheduled refreshes for locked previews.',
          'Для закреплённых превью SpeedDial пропускает первый автоматический снимок и обновления по расписанию.',
        )}</p>
        {!settings.newDialPreviewLocked && (
          <OptionalNumber name="newDialIntervalMinutes" label={t('Refresh interval (min)', 'Интервал обновления, мин')}
            min={1} max={Number.MAX_SAFE_INTEGER} placeholder={t('No schedule', 'Без расписания')} value={settings.newDialIntervalMinutes}
            onChange={(newDialIntervalMinutes) => changeSettings({ newDialIntervalMinutes })} />
        )}
      </section>
      <section class="options-block" aria-labelledby="preview-permissions">
        <h3 id="preview-permissions">{t('Site access', 'Доступ к сайтам')}</h3>
        <p>{t(
          'Manual and batch refreshes open a foreground capture window. Captures for new links and scheduled refreshes run in the background. Chrome manages site access. Previews are stored locally.',
          'Ручное и массовое обновление открывают окно снимка на переднем плане. Снимки при добавлении ссылки и по расписанию запускаются в фоне. Доступом к сайтам управляет Chrome. Снимки хранятся локально.',
        )}</p>
        {permissionStatus && <p class="status" role="status">{permissionStatus}</p>}
      </section>
      {savedData && <PreviewTools data={savedData} allowed={permission === 'failed' ? undefined : permission} />}
    </>
  );
}

