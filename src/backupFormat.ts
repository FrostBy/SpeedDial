import { t } from './i18n.ts';
import { decodeSpeedDial, parseDialUrl, type Dial, type Group, type SpeedDialData } from './speedDial.ts';

const SNAPSHOT_SUFFIX = /^(\d{4}-\d{2}-\d{2}T)(\d{2})-(\d{2})-(\d{2}\.\d{3}Z)-[\da-f-]{36}\.json$/;

const backupMessages = {
  missingData: ['No SpeedDial data is stored.', 'В хранилище нет данных SpeedDial.'],
  invalidData: ['The data does not match the SpeedDial format.', 'Данные не соответствуют формату SpeedDial.'],
  invalidJson: ['The file contains invalid JSON.', 'Файл содержит некорректный JSON.'],
  permission: ['Allow SpeedDial to write to the backup folder.', 'Разрешите SpeedDial запись в папку резервных копий.'],
  unavailable: ['The backup folder or file is unavailable.', 'Папка или файл резервной копии недоступны.'],
  pickerUnavailable: ['This browser cannot select a backup folder.', 'В этом браузере выбор папки недоступен.'],
  permissionDenied: ['Write access to the backup folder was denied.', 'Запись в папку резервных копий не разрешена.'],
  verification: ['The saved backup could not be verified.', 'Проверка записанной резервной копии не прошла.'],
  downloadFailed: ['Chrome could not complete the backup download.', 'Chrome не смог завершить загрузку резервной копии.'],
  downloadCleanup: ['Chrome could not remove an old backup download.', 'Chrome не смог удалить старую резервную копию из загрузок.'],
  saveState: ['Could not save backup state.', 'Не удалось сохранить данные резервного копирования.'],
  noFolder: ['Choose a backup folder first.', 'Сначала выберите папку резервных копий.'],
  noSafetySnapshot: ['No local snapshot has been saved yet.', 'Локальный снимок ещё не сохранён.'],
  changedSafetySnapshot: ['The local snapshot has changed. Select it again.', 'Локальный снимок обновился. Выберите его снова.'],
  missingSnapshot: ['The backup is unavailable in the selected folder.', 'Копия недоступна в выбранной папке.'],
  operation: ['The backup operation failed.', 'Не удалось выполнить операцию с резервной копией.'],
} as const;
const rotationMessages = ['Could not remove old snapshots.', 'Не удалось удалить старые снимки.'] as const;

export interface BackupProblem {
  code: keyof typeof backupMessages;
  browserError?: string;
  duringRotation?: boolean;
}

export function backupProblemMessage(problem: BackupProblem): string {
  const { code, browserError, duringRotation } = problem;
  const [en, ru] = backupMessages[code];
  const message = browserError ? t(`Browser error (${browserError}).`, `Ошибка браузера (${browserError}).`) : t(en, ru);
  return duringRotation ? `${t(...rotationMessages)} ${message}` : message;
}

export class BackupError extends Error {
  readonly code: BackupProblem['code'];

  constructor(code: BackupProblem['code']) {
    super(backupProblemMessage({ code }));
    this.code = code;
  }
}

export function legacyBackupProblem(message: string): BackupProblem {
  const rotationPrefix = `${rotationMessages[1]} `;
  const duringRotation = message.startsWith(rotationPrefix);
  const detail = duringRotation ? message.slice(rotationPrefix.length) : message;
  const code = (Object.keys(backupMessages) as BackupProblem['code'][]).find((key) => backupMessages[key][1] === detail);
  const browserError = /^Ошибка браузера \(([^)]+)\)\.$/.exec(detail)?.[1];
  return { code: code ?? 'operation', ...(browserError && { browserError }), ...(duringRotation && { duringRotation }) };
}

export function decodeBackup(value: unknown): SpeedDialData {
  if (value === undefined) {
    throw new BackupError('missingData');
  }

  try {
    return decodeSpeedDial(value);
  } catch {
    throw new BackupError('invalidData');
  }
}

export function parseBackup(text: string): SpeedDialData {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new BackupError('invalidJson');
  }
  return decodeBackup(value);
}

export function snapshotFileName(date: Date, owner: string, id: string, destination: 'auto' | 'download' = 'auto'): string {
  return `speeddial-${destination}-${owner}-${date.toISOString().replaceAll(':', '-')}-${id}.json`;
}

export function snapshotFileTime(name: string, owner: string): number | undefined {
  const prefix = `speeddial-auto-${owner}-`;
  if (!name.startsWith(prefix)) return;
  const match = SNAPSHOT_SUFFIX.exec(name.slice(prefix.length));
  if (!match) return;
  const [, date, hours, minutes, seconds] = match;
  const timestamp = Date.parse(`${date}${hours}:${minutes}:${seconds}`);
  if (Number.isFinite(timestamp)) return timestamp;
}

export function expiredSnapshotNames(names: string[], owner: string, current: string, keep: number): string[] {
  const managed = names.filter((name) => snapshotFileTime(name, owner) !== undefined);
  const previous = managed.filter((name) => name !== current).sort().reverse();
  return previous.slice(keep - Number(managed.includes(current)));
}

export async function retainDownloadSnapshots<T>(
  downloads: T[],
  keep: number,
  hasSnapshot: (download: T) => Promise<boolean>,
  removeSnapshot: (download: T) => Promise<void>,
): Promise<{ kept: T[]; failed: boolean }> {
  const available: T[] = [];
  try {
    for (const download of downloads) {
      if (await hasSnapshot(download)) available.push(download);
    }
  } catch {
    return { kept: downloads, failed: true };
  }

  const kept = available.slice(0, keep);
  for (const [index, expired] of available.slice(keep).entries()) {
    try {
      await removeSnapshot(expired);
    } catch {
      return { kept: [...kept, ...available.slice(keep + index)], failed: true };
    }
  }
  return { kept, failed: false };
}

export function backupCheckDeadline(checkedAt: number, intervalMinutes: number): number {
  return checkedAt + intervalMinutes * 2 * 60_000;
}

export function backupCheckDue(attemptedAt: number | undefined, intervalMinutes: number, now: number): boolean {
  return attemptedAt === undefined || now >= attemptedAt + intervalMinutes * 60_000;
}

function claimId(ids: Set<string>, id: string): string {
  while (ids.has(id)) id = crypto.randomUUID();
  ids.add(id);
  return id;
}

function withoutDialIdConflicts(dials: Dial[], ids: Set<string>): Dial[] {
  return dials.map((dial) => {
    const id = claimId(ids, dial.id);
    return id === dial.id ? dial : { ...dial, id };
  });
}

export function recoverGroups(data: SpeedDialData, incoming: Group[], mode: 'restore' | 'merge'): SpeedDialData {
  if (!incoming.length) return data;
  const groups = [...data.groups];
  const groupIds = new Set(groups.map((group) => group.id));
  const replacing = new Set(mode === 'restore' ? incoming.map((group) => group.id) : []);
  const dialIds = new Set(groups.flatMap((group) => replacing.has(group.id) ? [] : group.dials.map((dial) => dial.id)));

  for (const group of incoming) {
    if (mode === 'restore') {
      const position = groups.findIndex(({ id }) => id === group.id);
      const restored = { ...group, dials: withoutDialIdConflicts(group.dials, dialIds) };
      if (position === -1) groups.push(restored);
      else groups[position] = restored;
      continue;
    }

    const sameGroup = groups.findIndex(({ id, name }) => id === group.id && name === group.name);
    const position = sameGroup === -1 ? groups.findIndex(({ name }) => name === group.name) : sameGroup;
    const live = groups[position];
    const urlKey = ({ url }: Dial) => parseDialUrl(url)?.href ?? url;
    const urls = new Set(live?.dials.map(urlKey));
    const newDials = group.dials.filter((dial) => {
      const url = urlKey(dial);
      if (urls.has(url)) return false;
      urls.add(url);
      return true;
    });
    const dials = withoutDialIdConflicts(newDials, dialIds);
    if (live) {
      if (dials.length) groups[position] = { ...live, dials: [...live.dials, ...dials] };
    } else {
      groups.push({ ...group, id: claimId(groupIds, group.id), dials });
    }
  }
  return groups.length !== data.groups.length || groups.some((group, index) => group !== data.groups[index])
    ? { ...data, groups }
    : data;
}

export function recoverBackupSelection(
  current: SpeedDialData,
  snapshot: SpeedDialData,
  groups: Group[],
  mode: 'restore' | 'merge',
  includeSettings: boolean,
): SpeedDialData {
  const updated = recoverGroups(current, groups, mode);
  if (!includeSettings) return updated;

  const { trash: _snapshotTrash, ...snapshotData } = snapshot;
  return {
    ...snapshotData,
    groups: updated.groups,
    ...(updated.trash === undefined ? {} : { trash: updated.trash }),
  };
}
