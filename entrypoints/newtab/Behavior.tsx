import { useState } from 'preact/hooks';
import { DEFAULT_APPEARANCE } from '../../src/appearance';
import type { BehaviorSettings } from '../../src/behavior';
import { restoreTrashEntry, trashEntries } from '../../src/behaviorTrash';
import { language, t } from '../../src/i18n';
import type { SettingsProps } from '../../src/settingsDraft';
import { withDefaultGroup, type SpeedDialData } from '../../src/speedDial';
import { updateSpeedDial } from '../../src/storage';
import './behavior.scss';

export function BehaviorSettingsPanel({ data, onChange }: SettingsProps) {
  const groups = withDefaultGroup(data.groups);
  const behavior = data.behavior ?? {};
  const appearance = data.appearance ?? DEFAULT_APPEARANCE;
  const startup = behavior.startup ?? 'first';
  const startupGroupId = groups.find(({ id }) => id === behavior.startupGroupId)?.id ?? groups[0].id;

  function changeBehavior(patch: BehaviorSettings) {
    onChange({ ...data, behavior: { ...behavior, ...patch } });
  }

  return (
    <div class="options-block behavior-fields">
      <label>
        {t('Language', 'Язык')}
        <select name="language" value={behavior.language ?? 'auto'} onChange={(event) => {
          const language = event.currentTarget.value;
          if (language === 'auto' || language === 'en' || language === 'ru') changeBehavior({ language });
        }}>
          <option value="auto">{t('Auto', 'Авто')}</option>
          <option value="en">{t('English', 'Английский')}</option>
          <option value="ru">{t('Russian', 'Русский')}</option>
        </select>
      </label>
      <label>
        {t('Theme', 'Тема')}
        <select name="theme" value={appearance.theme} onChange={(event) => {
          const theme = event.currentTarget.value;
          if (theme === 'dark' || theme === 'light' || theme === 'system') {
            onChange({ ...data, appearance: { ...appearance, theme } });
          }
        }}>
          <option value="dark">{t('Dark', 'Тёмная')}</option>
          <option value="light">{t('Light', 'Светлая')}</option>
          <option value="system">{t('System', 'Системная')}</option>
        </select>
      </label>
      <label>
        {t('Group to show in a new tab', 'Группа при открытии новой вкладки')}
        <select name="startup" value={startup} onChange={(event) => {
          const startup = event.currentTarget.value;
          if (startup === 'chosen') changeBehavior({ startup, startupGroupId });
          if (startup === 'first' || startup === 'last') changeBehavior({ startup });
        }}>
          <option value="first">{t('First group', 'Первая группа')}</option>
          <option value="chosen">{t('Selected group', 'Выбранная группа')}</option>
          <option value="last">{t('Last opened group', 'Последняя открытая группа')}</option>
        </select>
      </label>
      {startup === 'chosen' && (
        <label>
          {t('Selected group', 'Выбранная группа')}
          <select name="startupGroupId" value={startupGroupId}
            onChange={(event) => changeBehavior({ startupGroupId: event.currentTarget.value })}>
            {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
        </label>
      )}
      <label>
        {t('Open links', 'Открывать ссылки')}
        <select name="linkOpening" value={behavior.linkOpening ?? 'current'} onChange={(event) => {
          const linkOpening = event.currentTarget.value;
          if (linkOpening === 'current' || linkOpening === 'new' || linkOpening === 'background') changeBehavior({ linkOpening });
        }}>
          <option value="current">{t('In the current tab', 'В текущей вкладке')}</option>
          <option value="new">{t('In a new tab', 'В новой вкладке')}</option>
          <option value="background">{t('In a background tab', 'В фоновой вкладке')}</option>
        </select>
      </label>
      <label class="checkbox-label">
        <input type="checkbox" name="confirmDeletion" checked={behavior.confirmDeletion ?? true}
          onChange={(event) => changeBehavior({ confirmDeletion: event.currentTarget.checked })} />
        {t('Confirm deletion', 'Подтверждать удаление')}
      </label>
    </div>
  );
}

export function TrashPanel({ data }: { data: SpeedDialData }) {
  const entries = trashEntries(data);
  const [restoring, setRestoring] = useState(false);
  const [status, setStatus] = useState<'restored' | 'failed'>();

  async function restore(id: string) {
    setRestoring(true);
    setStatus(undefined);
    try {
      await updateSpeedDial((stored) => restoreTrashEntry(stored, id));
      setStatus('restored');
    } catch {
      setStatus('failed');
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div class="options-block">
      <p>{t('Deleted links and groups are kept for 7 days.', 'Удалённые ссылки и группы хранятся 7 дней.')}</p>
      {entries.length === 0 && <p class="status">{t('Trash is empty.', 'Корзина пуста.')}</p>}
      <ul class="trash-list">
        {entries.map((entry) => (
          <li key={entry.id}>
            <div>
              <strong>{entry.kind === 'dial' ? entry.dial.title : entry.group.name}</strong>
              <p class="status">
                {entry.kind === 'dial' ? t('Link', 'Ссылка') : t('Group', 'Группа')} · {new Date(entry.deletedAt).toLocaleDateString(language())}
              </p>
            </div>
            <button type="button" class="button secondary" onClick={() => void restore(entry.id)} disabled={restoring}>
              {t('Restore', 'Восстановить')}
            </button>
          </li>
        ))}
      </ul>
      {status === 'restored' && <p class="status" role="status">{t('Item restored.', 'Запись восстановлена.')}</p>}
      {status === 'failed' && <p class="form-error" role="alert">
        {t('Could not restore the item. It may have expired.', 'Не удалось восстановить запись. Возможно, срок хранения истёк.')}
      </p>}
    </div>
  );
}

