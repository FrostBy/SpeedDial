import {
  BackupError, decodeBackup, expiredSnapshotNames, legacyBackupProblem, parseBackup, snapshotFileName, snapshotFileTime, type BackupProblem,
} from './backupFormat';
import { decodeSpeedDial, type SpeedDialData } from './speedDial';
import { readStoredSpeedDial, replaceSpeedDial, updateSpeedDial } from './storage';

const DATABASE = 'speedDialBackup';
const STORE = 'backup';
const STATE_KEY = 'state';
const SAFETY_SNAPSHOT_KEY = 'beforeImport';
const SAFETY_TIME_KEY = 'safetySnapshotTime';
const LOCK = 'speedDialBackup';
const CHANGES = 'speedDialBackupChanges';
const WRITE_OPTIONS = { mode: 'readwrite' } as const;

interface BackupDirectory extends FileSystemDirectoryHandle {
  queryPermission(options: typeof WRITE_OPTIONS): Promise<PermissionState>;
  requestPermission(options: typeof WRITE_OPTIONS): Promise<PermissionState>;
}

interface BackupState {
  directory: BackupDirectory;
  owner: string;
  last?: { file: string; savedAt: number; digest: string };
  checkedAt?: number;
  problem?: BackupProblem;
}

interface SafetySnapshot {
  value: unknown;
  savedAt: number;
}

export interface BackupLocation {
  directory?: BackupDirectory;
  canWrite: boolean;
  last?: BackupState['last'];
  checkedAt?: number;
  problem?: BackupProblem;
}

export interface BackupStatus extends BackupLocation {
  settings?: SpeedDialData['backup'];
  hasSafetySnapshot: boolean;
}

export interface BackupHistoryEntry {
  file?: string;
  savedAt: number;
}

export interface BackupHistory {
  entries: BackupHistoryEntry[];
  folderProblem?: BackupProblem;
}

function pickerWindow(): Window & {
  showDirectoryPicker?(options: typeof WRITE_OPTIONS): Promise<BackupDirectory>;
} {
  return window;
}

export function canSelectBackupFolder(): boolean {
  return typeof pickerWindow().showDirectoryPicker === 'function';
}

async function backupStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? new BackupError('saveState'));
    });
  } finally {
    database.close();
  }
}

async function readState(): Promise<BackupState | undefined> {
  const state = await backupStore<(Omit<BackupState, 'problem'> & { problem?: BackupProblem | string }) | undefined>(
    'readonly', (store) => store.get(STATE_KEY),
  );
  if (!state) return;
  const { problem, ...location } = state;
  return { ...location, problem: typeof problem === 'string' ? legacyBackupProblem(problem) : problem };
}

function notifyStatus(): void {
  const channel = new BroadcastChannel(CHANGES);
  channel.postMessage(null);
  channel.close();
}

async function writeState(state: BackupState): Promise<void> {
  await backupStore('readwrite', (store) => store.put(state, STATE_KEY));
  notifyStatus();
}

export function watchBackupStatus(onChange: () => void): () => void {
  const channel = new BroadcastChannel(CHANGES);
  channel.onmessage = onChange;
  return () => channel.close();
}

export function backupProblem(error: unknown): BackupProblem {
  if (error instanceof BackupError) return { code: error.code };
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') {
      return { code: 'permission' };
    }
    if (error.name === 'NotFoundError') {
      return { code: 'unavailable' };
    }
    return { code: 'operation', browserError: error.name };
  }
  return { code: 'operation' };
}

export async function readBackupLocation(): Promise<BackupLocation> {
  const state = await readState();
  const directory = state?.directory;
  const canWrite = directory ? await directory.queryPermission(WRITE_OPTIONS).catch(() => 'denied') === 'granted' : false;
  return { directory, canWrite, last: state?.last, checkedAt: state?.checkedAt, problem: state?.problem };
}

export async function readBackupStatus(): Promise<BackupStatus> {
  const [location, raw, snapshots] = await Promise.all([
    readBackupLocation(),
    readStoredSpeedDial(),
    backupStore('readonly', (store) => store.count(SAFETY_SNAPSHOT_KEY)),
  ]);
  let settings: SpeedDialData['backup'];
  let problem = location.problem;
  try {
    settings = raw === undefined && !location.last ? undefined : decodeBackup(raw).backup;
  } catch (error) {
    problem = backupProblem(error);
  }
  return { ...location, settings, problem, hasSafetySnapshot: snapshots > 0 };
}

export async function selectBackupFolder(): Promise<void> {
  const host = pickerWindow();
  if (!host.showDirectoryPicker) {
    throw new BackupError('pickerUnavailable');
  }

  const directory = await host.showDirectoryPicker(WRITE_OPTIONS);
  await navigator.locks.request(LOCK, async () => {
    const state = await readState();
    const sameDirectory = state && await state.directory.isSameEntry(directory);
    await writeState(sameDirectory
      ? { ...state, directory, problem: undefined }
      : { directory, owner: state?.owner ?? crypto.randomUUID() });
  });
  await autoBackup();
}

export async function authorizeBackupFolder(directory: BackupDirectory): Promise<void> {
  if (await directory.requestPermission(WRITE_OPTIONS) !== 'granted') {
    throw new BackupError('permissionDenied');
  }
  await autoBackup();
}

async function fileMatches(file: FileSystemFileHandle, contents: string): Promise<boolean> {
  return (await (await file.getFile()).text()) === contents;
}

async function saveSnapshot(directory: BackupDirectory, name: string, contents: string): Promise<void> {
  const file = await directory.getFileHandle(name, { create: true });
  try {
    const writable = await file.createWritable();
    try {
      await writable.write(contents);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => undefined);
      throw error;
    }
    if (!await fileMatches(file, contents)) {
      throw new BackupError('verification');
    }
  } catch (error) {
    await directory.removeEntry(name).catch(() => undefined);
    throw error;
  }
}

async function rotateSnapshots(state: BackupState, current: string, keep: number): Promise<void> {
  const names: string[] = [];
  for await (const entry of state.directory.values()) {
    if (entry.kind === 'file') {
      names.push(entry.name);
    }
  }
  for (const name of expiredSnapshotNames(names, state.owner, current, keep)) {
    await state.directory.removeEntry(name);
  }
}

async function recordAttempt(state: BackupState, keep: number | undefined): Promise<void> {
  if (keep !== undefined && state.last) {
    try {
      await rotateSnapshots(state, state.last.file, keep);
    } catch (error) {
      state = { ...state, problem: { ...backupProblem(error), duringRotation: true } };
    }
  }
  await writeState(state);
}

async function runBackup(force: boolean): Promise<void> {
  await navigator.locks.request(LOCK, async () => {
    const state = await readState();
    if (!state) {
      if (force) {
        throw new BackupError('noFolder');
      }
      return;
    }

    try {
      const raw = await readStoredSpeedDial();
      if (raw === undefined && !state.last && !force) {
        return;
      }
      const data = raw === undefined && !state.last ? decodeSpeedDial(undefined) : decodeBackup(raw);
      const settings = data.backup;
      if (!force && !settings) {
        return;
      }
      const { directory, owner } = state;
      if (await directory.queryPermission(WRITE_OPTIONS) !== 'granted') {
        throw new BackupError('permission');
      }

      const now = Date.now();
      if (!force && settings && state.checkedAt !== undefined && now - state.checkedAt < settings.intervalMinutes * 60_000) {
        if (state.problem?.code === 'permission' && !state.problem.duringRotation) {
          await writeState({ ...state, problem: undefined });
        }
        return;
      }

      const contents = JSON.stringify(data);
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(contents));
      const digest = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
      let last = state.last;
      if (!force && last?.digest === digest) {
        const existing = await directory.getFileHandle(last.file).catch(() => undefined);
        if (existing && await fileMatches(existing, contents)) {
          await recordAttempt({ ...state, checkedAt: now, problem: undefined }, settings?.keep);
          return;
        }
      }

      const name = snapshotFileName(new Date(now), owner, crypto.randomUUID());
      await saveSnapshot(directory, name, contents);
      last = { file: name, savedAt: now, digest };
      await recordAttempt({ ...state, last, checkedAt: now, problem: undefined }, settings?.keep);
    } catch (error) {
      const problem = backupProblem(error);
      if (problem.code !== state.problem?.code || problem.browserError !== state.problem.browserError || state.problem.duringRotation) {
        await writeState({ ...state, problem });
      }
      if (force) {
        throw error;
      }
    }
  });
}

export function autoBackup(): Promise<void> {
  return runBackup(false);
}

export function backupNow(): Promise<void> {
  return runBackup(true);
}

export async function exportBackupData(): Promise<string> {
  const value = await readStoredSpeedDial();
  return JSON.stringify(value === undefined ? decodeSpeedDial(undefined) : decodeBackup(value));
}

async function saveSafetySnapshot(previous: unknown): Promise<void> {
  const snapshot: SafetySnapshot = {
    value: previous === undefined ? decodeSpeedDial(undefined) : previous,
    savedAt: Date.now(),
  };
  await backupStore('readwrite', (store) => {
    store.put(snapshot, SAFETY_SNAPSHOT_KEY);
    return store.put(snapshot.savedAt, SAFETY_TIME_KEY);
  });
}

export async function bulkUpdateSpeedDial(
  update: (data: SpeedDialData) => SpeedDialData,
  { checkpointUnchanged = false } = {},
): Promise<void> {
  let saved = false;
  await updateSpeedDial((data) => {
    const updated = update(data);
    if (updated !== data) decodeBackup(updated);
    return updated;
  }, async (previous, changed) => {
    if (changed || checkpointUnchanged) {
      await saveSafetySnapshot(previous);
      saved = true;
    }
  });
  if (saved) notifyStatus();
}

export async function restoreBackup(data: SpeedDialData): Promise<void> {
  await replaceSpeedDial(decodeBackup(data), saveSafetySnapshot);
  notifyStatus();
}

function readSafetySnapshot(): Promise<SafetySnapshot | undefined> {
  return backupStore('readonly', (store) => store.get(SAFETY_SNAPSHOT_KEY));
}

export async function exportSafetySnapshot(): Promise<{ contents: string; savedAt: number }> {
  const snapshot = await readSafetySnapshot();
  if (!snapshot) throw new BackupError('noSafetySnapshot');
  return { contents: JSON.stringify(snapshot.value), savedAt: snapshot.savedAt };
}

async function readSafetySnapshotTime(): Promise<number | undefined> {
  const savedAt = await backupStore<number | undefined>('readonly', (store) => store.get(SAFETY_TIME_KEY));
  return savedAt ?? (await readSafetySnapshot())?.savedAt;
}

export async function readBackupHistory(): Promise<BackupHistory> {
  const [state, safetyTime] = await Promise.all([readState(), readSafetySnapshotTime()]);
  const entries: BackupHistoryEntry[] = safetyTime === undefined ? [] : [{ savedAt: safetyTime }];
  let folderProblem: BackupProblem | undefined;
  try {
    if (state && await state.directory.queryPermission(WRITE_OPTIONS) === 'granted') {
      for await (const entry of state.directory.values()) {
        if (entry.kind !== 'file') continue;
        const savedAt = snapshotFileTime(entry.name, state.owner);
        if (savedAt !== undefined) entries.push({ file: entry.name, savedAt });
      }
    }
  } catch (error) {
    folderProblem = backupProblem(error);
  }
  return { entries: entries.sort((a, b) => b.savedAt - a.savedAt), folderProblem };
}

export async function readHistorySnapshot(entry: BackupHistoryEntry): Promise<SpeedDialData> {
  if (!entry.file) {
    const snapshot = await readSafetySnapshot();
    if (snapshot?.savedAt !== entry.savedAt) throw new BackupError('changedSafetySnapshot');
    return decodeBackup(snapshot.value);
  }

  const state = await readState();
  if (!state || snapshotFileTime(entry.file, state.owner) !== entry.savedAt) {
    throw new BackupError('missingSnapshot');
  }
  const handle = await state.directory.getFileHandle(entry.file);
  return parseBackup(await (await handle.getFile()).text());
}
