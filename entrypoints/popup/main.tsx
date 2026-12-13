import { render, type TargetedSubmitEvent } from 'preact';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { startupGroup } from '../../src/behavior';
import { setLanguage, t } from '../../src/i18n';
import { parseDialUrl, withDefaultGroup, type SpeedDialData } from '../../src/speedDial';
import { readSpeedDial, updateSpeedDial } from '../../src/storage';
import { useAppearanceTheme } from '../newtab/theme';
import '../newtab/styles.scss';
import '../newtab/behavior.scss';
import './popup.scss';

const errors = {
  load: () => t('Could not load the site or SpeedDial data.', 'Не удалось загрузить сайт или данные SpeedDial.'),
  invalid: () => t('Enter a title and an HTTP or HTTPS address without a username or password.',
    'Введите название и адрес с http:// или https:// без логина и пароля.'),
  save: () => t('Could not save the link. Check that the group still exists.',
    'Не удалось сохранить ссылку. Проверьте, что группа ещё существует.'),
};

function ToolbarPopup() {
  const [data, setData] = useState<SpeedDialData>();
  const [ready, setReady] = useState<{ title: string; url: string }>();
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<keyof typeof errors>();
  setLanguage(data?.behavior?.language);
  const pageTitle = t('Add a link to SpeedDial', 'Добавить ссылку в SpeedDial');
  useAppearanceTheme(data?.appearance);

  useLayoutEffect(() => {
    document.title = pageTitle;
  }, [pageTitle]);

  useEffect(() => {
    const stored = readSpeedDial().then((data) => {
      setData(data);
      return data;
    });
    void Promise.all([stored, browser.tabs.query({ active: true, currentWindow: true })]).then(([data, [tab]]) => {
      const url = tab?.url ? parseDialUrl(tab.url) : undefined;
      setSelectedGroupId(startupGroup(withDefaultGroup(data.groups), data.behavior)?.id ?? '');
      setReady({ title: url ? tab.title?.trim() || url.hostname : '', url: url?.href ?? '' });
    }).catch(() => setError('load'));
  }, []);

  async function save(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const title = String(form.get('title') ?? '').trim();
    const url = parseDialUrl(String(form.get('url') ?? ''));
    const groupId = form.get('group');
    if (!title || !url) {
      setError('invalid');
      return;
    }

    setSaving(true);
    setError(undefined);
    const id = crypto.randomUUID();
    try {
      await updateSpeedDial((data) => {
        const groups = withDefaultGroup(data.groups);
        if (!groups.some((group) => group.id === groupId)) throw new Error('Group was removed');
        const dial = {
          id, title, url: url.href,
          previewLocked: data.previewSettings?.newDialPreviewLocked,
          intervalMinutes: data.previewSettings?.newDialIntervalMinutes,
        };
        return { ...data, groups: groups.map((group) => group.id === groupId ? { ...group, dials: [...group.dials, dial] } : group) };
      });
      void browser.runtime.sendMessage({ type: 'newDialPreview', id }).catch(() => undefined);
      window.close();
    } catch {
      setError('save');
      setSaving(false);
    }
  }

  const groups = data ? withDefaultGroup(data.groups) : [];
  return (
    <div class="toolbar-popup">
      <h1>{t('Add a link', 'Добавить ссылку')}</h1>
      {ready && (
        <form class="behavior-fields" onSubmit={save} noValidate>
          <label>{t('Title', 'Название')} <input name="title" defaultValue={ready.title} required disabled={saving} /></label>
          <label>{t('Address', 'Адрес')} <input name="url" type="url" defaultValue={ready.url} required disabled={saving} /></label>
          <label>
            {t('Group', 'Группа')}
            <select name="group" value={selectedGroupId} disabled={saving}
              onChange={(event) => setSelectedGroupId(event.currentTarget.value)}>
              {groups.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <button type="submit" class="button primary" disabled={saving}>{t('Save', 'Сохранить')}</button>
        </form>
      )}
      {!ready && !error && <p class="status" role="status">{t('Loading…', 'Загрузка…')}</p>}
      {error && <p class="form-error" role="alert">{errors[error]()}</p>}
    </div>
  );
}

render(<ToolbarPopup />, document.getElementById('app')!);
