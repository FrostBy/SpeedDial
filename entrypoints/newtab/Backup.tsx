import type { TargetedEvent, TargetedKeyboardEvent, TargetedMouseEvent } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import {
  authorizeBackupFolder,
  backupNow,
  backupProblem,
  bulkUpdateSpeedDial,
  canSelectBackupFolder,
  exportBackupData,
  exportSafetySnapshot,
  readBackupHistory,
  readBackupLocation,
  readBackupStatus,
  readHistorySnapshot,
  restoreBackup,
  selectBackupFolder,
  watchBackupStatus,
  type BackupHistoryEntry,
  type BackupLocation,
} from '../../src/backup';
import { backupCheckDeadline, backupProblemMessage, parseBackup, recoverBackupSelection, type BackupProblem } from '../../src/backupFormat';
import { language, t } from '../../src/i18n';
import type { SpeedDialData } from '../../src/speedDial';
import { FvdImport } from './FvdImport';
import './backup.scss';

function useBackupState<T>(read: () => Promise<T>, enabled = true) {
  const request = useRef(0);
  const [status, setStatus] = useState<T>();
  const [statusError, setStatusError] = useState<BackupProblem>();

  const refresh = useCallback(async () => {
    const current = ++request.current;
    try {
      const result = await read();
      if (current === request.current) {
        setStatus(result);
        setStatusError(undefined);
      }
    } catch (problem) {
      if (current === request.current) setStatusError(backupProblem(problem));
    }
  }, [read]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const unsubscribe = watchBackupStatus(refresh);
    window.addEventListener('focus', refresh);
    return () => {
      request.current++;
      unsubscribe();
      window.removeEventListener('focus', refresh);
    };
  }, [enabled, refresh]);

  return { status, statusError: statusError && backupProblemMessage(statusError), refresh };
}

const recoverySuccess = {
  restored: ['Data restored.', 'Данные восстановлены.'],
  settings: ['Settings restored.', 'Настройки восстановлены.'],
  merged: ['Groups merged.', 'Группы объединены.'],
  mergedWithSettings: ['Groups merged and settings restored.', 'Группы объединены, настройки восстановлены.'],
} as const;

function useBackupAction(refresh: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<BackupProblem>();
  const [message, setMessage] = useState<keyof typeof recoverySuccess>();
  const [area, setArea] = useState<'file' | 'history'>();

  async function perform(target: 'file' | 'history', action: () => Promise<void>, success?: keyof typeof recoverySuccess): Promise<void> {
    setBusy(true);
    setArea(target);
    setError(undefined);
    setMessage(undefined);
    try {
      await action();
      if (success) setMessage(success);
    } catch (problem) {
      setError(backupProblem(problem));
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  const success = message && recoverySuccess[message];
  return { busy, error, message: success && t(success[0], success[1]), area, perform };
}

function downloadBackup(contents: string, savedAt = Date.now(), prefix = 'speeddial-backup'): void {
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${prefix}-${new Date(savedAt).toISOString().replaceAll(':', '-')}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const fallbackDestination = [
  'Using Downloads/SpeedDial as the backup destination.',
  'Для резервных копий используется папка Downloads/SpeedDial.',
] as const;

function useBackupWarning(schedule: SpeedDialData['backup'], status: BackupLocation | undefined, error = '') {
  const [overdue, setOverdue] = useState(false);
  const interval = schedule?.intervalMinutes;
  const checkedAt = status?.checkedAt;

  useEffect(() => {
    if (!interval) {
      setOverdue(false);
      return;
    }

    const deadline = backupCheckDeadline(checkedAt ?? Date.now(), interval);
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      const remaining = deadline - Date.now();
      setOverdue(remaining <= 0);
      if (remaining > 0) timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
    }
    check();
    return () => clearTimeout(timer);
  }, [checkedAt, interval]);

  if (!schedule) return '';
  if (error) return error;
  if (status?.problem) return backupProblemMessage(status.problem);
  if (status && !status.canWrite && !status.fallbackActive) {
    return status.directory ? t('Allow write access to the backup folder.', 'Разрешите запись в папку резервных копий.')
      : t('Choose a backup folder.', 'Выберите папку резервных копий.');
  }
  return overdue ? t('Two scheduled backup checks were missed.', 'Пропущены две плановые проверки резервных копий.') : '';
}

export function BackupWarning({ schedule }: { schedule?: SpeedDialData['backup'] }) {
  const { status, statusError } = useBackupState(readBackupLocation, Boolean(schedule));
  const warning = useBackupWarning(schedule, status, statusError);
  const description = schedule && status?.fallbackActive
    ? [t(...fallbackDestination), warning, t(
      'Open Settings → Data → Local backups to restore folder access.',
      'Чтобы восстановить доступ к папке, откройте «Настройки» → «Данные» → «Локальные копии».',
    )].filter(Boolean).join(' ')
    : warning;

  return description
    ? <span class="backup-warning-mark" role="img" aria-label={description} title={description}>!</span>
    : null;
}

type PendingBackup = { data: SpeedDialData } & ({ source: 'file'; name: string } | { source: 'history'; entry: BackupHistoryEntry });

const recoveryActions = {
  full: {
    label: ['Restore everything', 'Восстановить всё'],
    consequence: [
      'This replaces groups, their backgrounds and link previews, the trash, and settings with data from the backup.',
      'Группы с их фоном и превью ссылок, корзина и настройки будут заменены данными из копии.',
    ],
  },
  restore: {
    label: ['Replace selected groups', 'Заменить выбранные группы'],
    consequence: [
      'Selected groups are restored with their backgrounds and link previews. They replace current groups with matching IDs. Groups without a matching ID are added.',
      'Выбранные группы восстановятся со своим фоном и превью ссылок. Они заменят текущие группы с теми же идентификаторами. Если совпадения нет, группа будет добавлена.',
    ],
  },
  merge: {
    label: ['Merge selected groups', 'Объединить выбранные группы'],
    consequence: [
      'Links are added to groups with matching names. Existing tiles are kept for duplicate URLs. Groups with new names are added with their backgrounds.',
      'Ссылки добавятся в одноимённые группы. Для повторяющихся адресов сохранятся текущие карточки. Группы с новыми именами будут добавлены со своим фоном.',
    ],
  },
} as const;

function BackupRecovery({ pending, busy, canEdit, dirty, perform, close, onRestored, onRestoring }: {
  pending: PendingBackup;
  busy: boolean;
  canEdit: boolean;
  dirty: boolean;
  perform: ReturnType<typeof useBackupAction>['perform'];
  close: () => void;
  onRestored: () => void;
  onRestoring?: (busy: boolean) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [includeSettings, setIncludeSettings] = useState(false);
  const [mode, setMode] = useState<keyof typeof recoveryActions>();
  const confirmation = useRef<HTMLDivElement>(null);
  const { data } = pending;
  const name = pending.source === 'file' ? pending.name : historyName(pending.entry);
  const linkCount = data.groups.reduce((total, group) => total + group.dials.length, 0);
  const groups = data.groups.filter(({ id }) => selected.includes(id));
  const canReplace = canEdit && Boolean(groups.length || includeSettings);
  const canMerge = canEdit && groups.length > 0;
  const canConfirm = mode === 'full' || (mode === 'merge' ? canMerge : canReplace);
  const restoresSettings = mode === 'full' || includeSettings;
  const restoreLabel = !includeSettings ? t(...recoveryActions.restore.label) : groups.length
    ? t('Replace selected groups and settings', 'Заменить выбранные группы и настройки')
    : t('Restore settings', 'Восстановить настройки');
  const mergeLabel = includeSettings ? t('Merge groups and restore settings', 'Объединить группы и восстановить настройки')
    : t(...recoveryActions.merge.label);

  useEffect(() => {
    if (mode) confirmation.current?.focus();
  }, [mode]);

  function apply(): void {
    if (!mode || busy || !canConfirm) return;
    let success: keyof typeof recoverySuccess = 'restored';
    if (mode === 'merge') success = includeSettings ? 'mergedWithSettings' : 'merged';
    if (mode === 'restore' && !groups.length) success = 'settings';

    void perform(pending.source, async () => {
      if (restoresSettings) onRestoring?.(true);
      try {
        if (mode === 'full') await restoreBackup(data);
        else {
          await bulkUpdateSpeedDial((current) => recoverBackupSelection(current, data, groups, mode, includeSettings));
        }
        if (restoresSettings) onRestored();
        close();
      } finally {
        if (restoresSettings) onRestoring?.(false);
      }
    }, success);
  }

  if (mode) {
    const label = mode === 'restore' ? restoreLabel : mode === 'merge' ? mergeLabel : t(...recoveryActions.full.label);
    const [consequenceEn, consequenceRu] = recoveryActions[mode].consequence;
    return (
      <div class="backup-confirmation" ref={confirmation} tabIndex={-1}>
        <p><strong>{label}</strong> {t(`from backup “${name}”`, `из копии «${name}»`)}</p>
        {(mode !== 'restore' || groups.length > 0) && <p>{t(consequenceEn, consequenceRu)}</p>}
        {restoresSettings && (
          <p>{t(
            'This restores the shared background, grid, appearance, labels, behavior, preview settings and backup schedule. Any missing settings use their defaults.',
            'Из копии будут восстановлены общий фон, сетка, оформление, подписи, поведение, параметры превью и расписание резервного копирования. Для отсутствующих настроек будут использованы значения по умолчанию.',
          )}</p>
        )}
        {mode !== 'full' && <p>{t(`Groups selected: ${groups.length}.`, `Выбрано групп ${groups.length}.`)}</p>}
        <p>{t('SpeedDial saves your current data in a local snapshot before applying changes.', 'Перед изменениями SpeedDial сохранит текущие данные в локальном снимке.')}</p>
        {restoresSettings && dirty && (
          <p class="form-error" role="alert">{t('Unsaved settings changes will be discarded after a successful restore.', 'Несохранённые изменения настроек будут сброшены после успешного восстановления.')}</p>
        )}
        <div class="backup-actions">
          <button type="button" class="button secondary" disabled={busy} onClick={() => setMode(undefined)}>{t('Cancel', 'Отмена')}</button>
          <button type="button" class={`button ${mode === 'merge' && !includeSettings ? 'primary' : 'danger'}`}
            disabled={busy || !canConfirm} onClick={apply}>{t('Confirm', 'Подтвердить')}</button>
        </div>
      </div>
    );
  }

  return (
    <div class="backup-confirmation">
      <p>{t(`Backup “${name}”. Groups: ${data.groups.length}, links: ${linkCount}.`, `Копия «${name}». Групп ${data.groups.length}, ссылок ${linkCount}.`)}</p>
      {canEdit && data.groups.length > 0 && (
        <fieldset class="backup-groups" disabled={busy}>
          <legend>{t('Groups to replace or merge', 'Группы для замены или объединения')}</legend>
          <div class="backup-actions">
            <button type="button" class="button secondary" onClick={() => setSelected(data.groups.map(({ id }) => id))}
              disabled={selected.length === data.groups.length}>{t('Select all', 'Выбрать все')}</button>
            <button type="button" class="button secondary" onClick={() => setSelected([])}
              disabled={!selected.length}>{t('Clear selection', 'Снять выбор')}</button>
          </div>
          {data.groups.map((group) => (
            <label key={group.id}>
              <input type="checkbox" checked={selected.includes(group.id)} onChange={(event) => {
                setSelected(event.currentTarget.checked ? [...selected, group.id] : selected.filter((id) => id !== group.id));
              }} />
              {group.name} ({group.dials.length})
            </label>
          ))}
        </fieldset>
      )}
      <label class="checkbox-label">
        <input type="checkbox" checked={includeSettings} disabled={busy || !canEdit}
          aria-describedby="restore-settings-description" onChange={(event) => setIncludeSettings(event.currentTarget.checked)} />
        {t('Settings', 'Настройки')}
      </label>
      <p class="status" id="restore-settings-description">
        {t(
          'Includes the shared background and backup schedule. Each group background is restored with its group.',
          'Включают общий фон и расписание резервного копирования. Фон каждой группы восстанавливается вместе с ней.',
        )}
      </p>
      <div class="backup-actions">
        <button type="button" class="button secondary" disabled={busy} onClick={close}>{t('Cancel', 'Отмена')}</button>
        <button type="button" class="button danger" disabled={busy} onClick={() => setMode('full')}>{t(...recoveryActions.full.label)}</button>
        {canEdit && (
          <button type="button" class="button secondary" disabled={busy || !canReplace}
            onClick={() => setMode('restore')}>{restoreLabel}</button>
        )}
        {canEdit && data.groups.length > 0 && (
          <button type="button" class="button secondary" disabled={busy || !canMerge}
            onClick={() => setMode('merge')}>{mergeLabel}</button>
        )}
      </div>
    </div>
  );
}

function historyName(entry: BackupHistoryEntry): string {
  const date = new Date(entry.savedAt).toLocaleString(language());
  return entry.file ? date : t(`Local snapshot before changes, ${date}`, `Локальный снимок перед изменениями, ${date}`);
}

const dataTabs = [
  { id: 'import', label: ['Import and export', 'Импорт и экспорт'] },
  { id: 'backup', label: ['Local backups', 'Локальные копии'] },
] as const;

export function DataPanel({ data, savedData, onChange, dirty, onRestored, onRestoring, onNavigate, route }: {
  data?: SpeedDialData;
  savedData?: SpeedDialData;
  onChange: (next: SpeedDialData) => void;
  dirty: boolean;
  onRestored: () => void;
  onRestoring?: (busy: boolean) => void;
  onNavigate?: (event: TargetedMouseEvent<HTMLAnchorElement>) => void;
  route: string;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const { status, statusError, refresh } = useBackupState(readBackupStatus);
  const { status: history, statusError: historyError, refresh: refreshHistory } = useBackupState(readBackupHistory);
  const { busy, area, error, message, perform } = useBackupAction(async () => {
    await Promise.all([refresh(), refreshHistory()]);
  });
  const [pending, setPending] = useState<PendingBackup>();
  const settings = savedData?.backup;
  const schedule = data?.backup;
  const directory = status?.directory;
  const problem = status?.problem;
  const statusProblem = problem && backupProblemMessage(problem);
  const historyActionFailed = error && (error.code !== problem?.code || error.browserError !== problem.browserError || problem.duringRotation);
  const folderProblem = history?.folderProblem && backupProblemMessage(history.folderProblem);
  const canPickFolder = canSelectBackupFolder();
  const warning = useBackupWarning(settings, status, statusError);
  const activeTab = route === 'backup' ? 'backup' : 'import';
  const fallbackActive = Boolean(settings && status?.fallbackActive);
  const scheduleMessage = !settings ? t('Automatic backups are off.', 'Автокопирование сейчас выключено.')
    : fallbackActive ? t(...fallbackDestination)
      : status?.canWrite ? t('Automatic backups use the selected folder.', 'Автокопирование использует выбранную папку.')
        : '';

  function navigateTabs(event: TargetedKeyboardEvent<HTMLAnchorElement>): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let target: typeof activeTab;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        target = activeTab === 'import' ? 'backup' : 'import';
        break;
      case 'Home': target = 'import'; break;
      case 'End': target = 'backup'; break;
      case ' ': target = activeTab; break;
      default: return;
    }
    event.preventDefault();
    event.currentTarget.parentElement?.querySelector<HTMLAnchorElement>(`a[href="#${target}"]`)?.click();
  }

  function openSnapshot(entry: BackupHistoryEntry): void {
    setPending(undefined);
    void perform('history', async () => setPending({ source: 'history', entry, data: await readHistorySnapshot(entry) }));
  }

  function readFile(event: TargetedEvent<HTMLInputElement, Event>): void {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setPending(undefined);
    void perform('file', async () => setPending({ source: 'file', name: file.name, data: parseBackup(await file.text()) }));
  }

  function chooseFolder(): void {
    void perform('history', async () => {
      try {
        await selectBackupFolder();
      } catch (problem) {
        if (!(problem instanceof DOMException && problem.name === 'AbortError')) throw problem;
      }
    });
  }

  function toggleSchedule(enabled: boolean): void {
    if (!data) return;
    const next = { ...data };
    if (enabled) next.backup = settings ?? { intervalMinutes: NaN, keep: NaN };
    else delete next.backup;
    onChange(next);
  }

  const recovery = pending && (
    <BackupRecovery pending={pending} canEdit={Boolean(data)} busy={busy} dirty={dirty} perform={perform}
      close={() => setPending(undefined)} onRestored={onRestored} onRestoring={onRestoring} />
  );
  const result = (
    <>
      {error && <p class="form-error" role="alert">{backupProblemMessage(error)}</p>}
      {message && <p role="status">{message}</p>}
    </>
  );

  return (
    <div class="data-panel">
      <div class="data-tabs" role="tablist" aria-label={t('Data operations', 'Операции с данными')}>
        {dataTabs.map(({ id, label: [en, ru] }) => (
          <a key={id} id={`data-tab-${id}`} href={`#${id}`} role="tab" aria-selected={activeTab === id}
            aria-controls={id} tabIndex={activeTab === id ? 0 : -1} onClick={onNavigate} onKeyDown={navigateTabs}>{t(en, ru)}</a>
        ))}
      </div>
      <section id="import" role="tabpanel" tabIndex={0} aria-labelledby="data-tab-import" hidden={activeTab !== 'import'}>
        <section class="speeddial-backup-file" aria-labelledby="backup-json">
          <h3 id="backup-json">{t('SpeedDial import and export', 'Импорт и экспорт SpeedDial')}</h3>
          <div class="backup-actions">
            <button type="button" class="button secondary" disabled={busy}
              onClick={() => fileInput.current?.click()}>{t('Open JSON backup', 'Открыть копию JSON')}</button>
            <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={readFile} />
            <button type="button" class="button secondary" disabled={busy}
              onClick={() => void perform('file', async () => downloadBackup(await exportBackupData()))}>{t('Download JSON', 'Скачать JSON')}</button>
            {status?.hasSafetySnapshot && (
              <button type="button" class="button secondary" disabled={busy} onClick={() => void perform('file', async () => {
                const previous = await exportSafetySnapshot();
                downloadBackup(previous.contents, previous.savedAt, 'speeddial-safety');
              })}>{t('Download local snapshot', 'Скачать локальный снимок')}</button>
            )}
          </div>
          {pending?.source === 'file' && recovery}
          {area === 'file' && result}
        </section>
        <FvdImport canImport={Boolean(data) && !busy} />
      </section>
      <section id="backup" role="tabpanel" tabIndex={0} aria-labelledby="data-tab-backup" hidden={activeTab !== 'backup'}>
        <h3>{t('Local backups', 'Локальные резервные копии')}</h3>
        {!canPickFolder ? (
          <p>{t('This browser cannot select a backup folder.', 'Выбор папки недоступен в этом браузере.')}</p>
        ) : status && (
          <>
            <p>{directory ? <>{t('Folder', 'Папка')} <strong>{directory.name}</strong></> : t('No folder selected.', 'Папка не выбрана.')}</p>
            <div class="backup-actions">
              <button type="button" class="button secondary" disabled={busy} onClick={chooseFolder}>
                {directory ? t('Change folder', 'Сменить папку') : t('Choose folder', 'Выбрать папку')}
              </button>
              {directory && (!status.canWrite || fallbackActive) && (
                <button type="button" class="button primary" disabled={busy}
                  onClick={() => void perform('history', () => authorizeBackupFolder(directory))}>
                  {status.canWrite ? t('Retry folder', 'Проверить папку снова') : t('Allow write access', 'Разрешить запись')}
                </button>
              )}
              {status.canWrite && (
                <button type="button" class="button secondary" disabled={busy}
                  onClick={() => void perform('history', backupNow)}>{t('Save snapshot now', 'Сохранить снимок сейчас')}</button>
              )}
            </div>
          </>
        )}
        {status?.checkedAt !== undefined && (
          <p>{t('Last successful backup check', 'Последняя успешная проверка копий')} {new Date(status.checkedAt).toLocaleString(language())}</p>
        )}
        {status?.last && (
          <p>{t('Latest snapshot in the selected folder', 'Последний снимок в выбранной папке')} {new Date(status.last.savedAt).toLocaleString(language())}</p>
        )}
        {status?.lastDownload && (
          <>
            <p>{t('Latest snapshot in Downloads/SpeedDial', 'Последний снимок в Downloads/SpeedDial')} {new Date(status.lastDownload.savedAt).toLocaleString(language())}</p>
            <p>{t(
              'To restore a downloaded snapshot, use Open JSON backup under Import and export.',
              'Чтобы восстановить данные из скачанного снимка, выберите «Открыть копию JSON» в разделе «Импорт и экспорт».',
            )}</p>
          </>
        )}
        {data && (
          <div class="backup-schedule">
            <h4>{t('Schedule', 'Расписание')}</h4>
            <p role="status">{scheduleMessage}</p>
            <label class="checkbox-label">
              <input type="checkbox" checked={Boolean(schedule)} disabled={busy || (!schedule && !status?.canWrite)}
                aria-describedby="backup-fallback-description" onChange={(event) => toggleSchedule(event.currentTarget.checked)} />
              {t('Schedule automatic backups', 'Автокопирование по расписанию')}
            </label>
            <p id="backup-fallback-description">{t(
              'If the selected folder becomes inaccessible, scheduled backups are saved as unencrypted JSON in the SpeedDial folder under Chrome Downloads.',
              'Если выбранная папка станет недоступна, резервные копии по расписанию будут сохраняться в папку SpeedDial в загрузках Chrome. Файлы JSON хранятся без шифрования.',
            )}</p>
            {schedule && (
              <div class="backup-fields">
                {([
                  ['intervalMinutes', t('Interval, minutes', 'Интервал, минут')],
                  ['keep', t('Snapshots to keep', 'Количество снимков')],
                ] as const).map(([field, label]) => (
                  <label key={field}>{label}
                    <input type="number" name={field} min="1" max={Number.MAX_SAFE_INTEGER} step="1" required data-settings-size disabled={busy}
                      value={Number.isNaN(schedule[field]) ? '' : schedule[field]}
                      onInput={(event) => onChange({
                        ...data,
                        backup: { ...schedule, [field]: event.currentTarget.valueAsNumber },
                      })} />
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
        {(statusProblem || warning || statusError) && <p class="form-error" role="alert">{statusProblem || warning || statusError}</p>}
        <div class="backup-history">
          <h4>{t('Backup history', 'История копий')}</h4>
          {status && !status.canWrite && (directory || canPickFolder) && (
            <p>{directory
              ? t('Backups in the folder are hidden until access is granted.', 'Копии из папки скрыты до получения доступа.')
              : t('Choose a folder to see its backups.', 'Выберите папку, чтобы просмотреть её копии.')}</p>
          )}
          {history && (
            history.entries.length ? (
              <ul>
                {history.entries.map((entry) => (
                  <li key={entry.file ?? entry.savedAt}>
                    <span>{historyName(entry)}</span>
                    <button type="button" class="button secondary" disabled={busy}
                      aria-label={t(`Open backup ${historyName(entry)}`, `Открыть копию ${historyName(entry)}`)}
                      onClick={() => openSnapshot(entry)}>{t('Open', 'Открыть')}</button>
                  </li>
                ))}
              </ul>
            ) : status?.canWrite && !folderProblem && <p>{t('The folder has no backups yet.', 'В папке пока нет копий.')}</p>
          )}
          {(historyError || folderProblem) && <p class="form-error" role="alert">{historyError || folderProblem}</p>}
          {pending?.source === 'history' && recovery}
          {area === 'history' && (historyActionFailed || message) && result}
        </div>
      </section>
    </div>
  );
}
