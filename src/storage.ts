import { browser } from 'wxt/browser';
import { decodeSpeedDial, type SpeedDialData } from './speedDial';

const STORAGE_KEY = 'speedDial';

export async function readStoredSpeedDial(): Promise<unknown> {
  const values = await browser.storage.local.get(STORAGE_KEY);
  return values[STORAGE_KEY];
}

export async function readSpeedDial(): Promise<SpeedDialData> {
  return decodeSpeedDial(await readStoredSpeedDial());
}

export async function updateSpeedDial(
  update: (data: SpeedDialData) => SpeedDialData,
  beforeWrite?: (previous: unknown, changed: boolean) => Promise<void>,
): Promise<void> {
  // Serialize read-modify-write across open new tabs so a later write preserves earlier edits.
  await navigator.locks.request(STORAGE_KEY, async () => {
    const previous = await readStoredSpeedDial();
    const data = decodeSpeedDial(previous);
    const next = update(data);
    const changed = next !== data;
    await beforeWrite?.(previous, changed);
    if (changed) {
      await browser.storage.local.set({ [STORAGE_KEY]: next });
    }
  });
}

export async function replaceSpeedDial(data: SpeedDialData, beforeReplace: (previous: unknown) => Promise<void>): Promise<void> {
  await navigator.locks.request(STORAGE_KEY, async () => {
    await beforeReplace(await readStoredSpeedDial());
    await browser.storage.local.set({ [STORAGE_KEY]: data });
  });
}

export function watchSpeedDial(onChange: (value: unknown) => void): () => void {
  const listener: Parameters<typeof browser.storage.local.onChanged.addListener>[0] = (changes) => {
    if (STORAGE_KEY in changes) {
      onChange(changes[STORAGE_KEY].newValue);
    }
  };

  browser.storage.local.onChanged.addListener(listener);
  return () => browser.storage.local.onChanged.removeListener(listener);
}
