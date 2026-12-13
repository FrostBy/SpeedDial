import { browser } from 'wxt/browser';

export interface PreviewVisit {
  token: string;
  tabId: number;
  windowId: number;
  dialId: string;
  url: string;
  attemptAt?: number;
}

const KEY_PREFIX = 'previewVisit:';

export async function readPreviewVisit(tabId: number): Promise<PreviewVisit | undefined> {
  const key = KEY_PREFIX + tabId;
  return (await browser.storage.session.get<Record<string, PreviewVisit | undefined>>(key))[key];
}

export async function writePreviewVisit(visit: PreviewVisit): Promise<void> {
  await browser.storage.session.set({ [KEY_PREFIX + visit.tabId]: visit });
}

export async function removePreviewVisit(tabId: number, token?: string): Promise<void> {
  if (token === undefined || (await readPreviewVisit(tabId))?.token === token) {
    await browser.storage.session.remove(KEY_PREFIX + tabId);
  }
}

export async function previewVisitsInWindow(windowId: number): Promise<PreviewVisit[]> {
  const entries = await browser.storage.session.get<Record<string, PreviewVisit | undefined>>(null);
  return Object.entries(entries).flatMap(([key, visit]) =>
    key.startsWith(KEY_PREFIX) && visit?.windowId === windowId ? [visit] : []);
}
