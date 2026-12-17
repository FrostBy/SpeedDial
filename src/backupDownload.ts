import { browser, type Browser } from 'wxt/browser';

const FOLDER = 'SpeedDial';
const OFFSCREEN_PAGE = 'backup-blob.html';

interface OffscreenClient {
  url: string;
  postMessage(blob: Blob, transfer: MessagePort[]): void;
}

function ownedDownload(download: Browser.downloads.DownloadItem, filename: string): boolean {
  return download.byExtensionId === browser.runtime.id
    && download.url.startsWith(`blob:${browser.runtime.getURL('/')}`)
    && download.state === 'complete'
    && download.exists
    && download.filename.replaceAll('\\', '/').endsWith(`/${FOLDER}/${filename}`);
}

export async function hasDownload(id: number, filename: string): Promise<boolean> {
  const [download] = await browser.downloads.search({ id });
  return !!download && ownedDownload(download, filename);
}

export async function removeDownload(id: number, filename: string): Promise<void> {
  if (await hasDownload(id, filename)) await browser.downloads.removeFile(id);
}

export async function refreshDownloadExistence(downloads: { id: number; file: string }[]): Promise<boolean> {
  try {
    let listed = false;
    for (const { id, file } of downloads) {
      if (await hasDownload(id, file)) listed = true;
    }
    // shortcut: search refreshes existence asynchronously, use a completion signal if Chrome exposes one.
    if (listed) await new Promise((resolve) => setTimeout(resolve, 1_000));
    return true;
  } catch {
    return false;
  }
}

function waitForDownload(id: number, filename: string, url: string): Promise<void> {
  const { downloads } = browser;
  return new Promise((resolve, reject) => {
    const finish = (error?: unknown) => {
      clearTimeout(timeout);
      downloads.onChanged.removeListener(onChanged);
      downloads.onErased.removeListener(onErased);
      if (error === undefined) resolve();
      else reject(error);
    };
    const check = () => {
      void downloads.search({ id }).then(([download]) => {
        if (!download || download.state === 'interrupted') {
          finish(new Error(download?.error ?? 'Backup download interrupted'));
        } else if (download.state === 'complete') {
          finish(download.url === url && ownedDownload(download, filename)
            ? undefined
            : new Error('Backup download could not be verified'));
        }
      }).catch(finish);
    };
    const onChanged = (change: Browser.downloads.DownloadDelta) => {
      if (change.id === id && change.state) check();
    };
    const onErased = (erased: number) => {
      if (erased === id) finish(new Error('Backup download was erased'));
    };
    const timeout = setTimeout(() => finish(new Error('Backup download timed out')), 25_000);
    downloads.onChanged.addListener(onChanged);
    downloads.onErased.addListener(onErased);
    // Tiny backups can complete before Chrome returns the download ID.
    check();
  });
}

async function saveDownload(url: string, filename: string): Promise<number> {
  const id = await browser.downloads.download({
    url,
    filename: `${FOLDER}/${filename}`,
    saveAs: false,
    conflictAction: 'uniquify',
  });
  try {
    await waitForDownload(id, filename, url);
    return id;
  } catch (error) {
    await browser.downloads.cancel(id).catch(() => undefined);
    throw error;
  }
}

function requestBlobUrl(client: OffscreenClient, blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    const finish = (url?: unknown) => {
      clearTimeout(timeout);
      port1.close();
      if (typeof url === 'string') resolve(url);
      else reject(new Error('Could not create a backup Blob URL'));
    };
    const timeout = setTimeout(finish, 5_000);
    port1.onmessage = ({ data }) => finish(data);
    try {
      // Service worker messaging transfers Blobs without the runtime message size limit.
      client.postMessage(blob, [port2]);
    } catch {
      port2.close();
      finish();
    }
  });
}

export async function downloadSnapshot(contents: string, filename: string): Promise<number> {
  const blob = new Blob([contents], { type: 'application/json' });
  if (typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(blob);
    try {
      return await saveDownload(url, filename);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const { clients } = globalThis as typeof globalThis & {
    clients: { matchAll(options: { includeUncontrolled: boolean }): Promise<OffscreenClient[]> };
  };
  const offscreenUrl = `${browser.runtime.getURL('/')}${OFFSCREEN_PAGE}`;
  const findDocument = async () => (await clients.matchAll({ includeUncontrolled: true }))
    .find((client) => client.url === offscreenUrl);

  // The backup lock serializes calls across the worker and settings pages.
  let document = await findDocument();
  if (!document) {
    await browser.offscreen.createDocument({
      url: OFFSCREEN_PAGE,
      reasons: ['BLOBS'],
      justification: 'Save local backup snapshots from the background worker.',
    });
  }
  try {
    document ??= await findDocument();
    if (!document) throw new Error('Backup document did not load');
    return await saveDownload(await requestBlobUrl(document, blob), filename);
  } finally {
    await browser.offscreen.closeDocument().catch(() => undefined);
  }
}
