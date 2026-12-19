import { browser } from 'wxt/browser';
import { t } from './i18n';
import { encodePreview } from './previewImage';
import { AUTOMATIC_CAPTURE_WINDOW_OPTIONS, isExactPreviewPage, isPreviewPage } from './previewPolicy';
import { DEFAULT_PREVIEW_CAPTURE, type PreviewSettings } from './previewSettings';

const LOAD_TIMEOUT_MS = 20_000;
const windowFocused = () => t('The capture window gained focus.', 'Окно захвата получило фокус.');
const tabChanged = () => t('The capture tab changed or is unavailable.', 'Вкладка захвата сменилась или недоступна.');
const pageChangedMessage = () => t('The page changed during capture.', 'Страница изменилась во время захвата.');
export const previewAccessRestricted = () => t(
  'Chrome restricted access to sites for preview captures.',
  'Chrome ограничил доступ к сайтам для снимков.',
);
export const previewAccessCheckFailed = () => t(
  'Could not check site access for preview captures.',
  'Не удалось проверить доступ к сайтам для снимков.',
);
let lastCaptureStartedAt = 0;

export function hasPreviewPermission(): Promise<boolean> {
  return browser.permissions.contains({ origins: ['<all_urls>'] });
}

async function readPreviewDocumentId(tabId: number): Promise<string> {
  const [injection] = await browser.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    world: 'ISOLATED',
    func: () => null,
  }).catch(() => []);
  if (injection?.frameId !== 0 || !injection.documentId) throw new Error(pageChangedMessage());
  return injection.documentId;
}

async function captureFrame(windowId: number, settings: PreviewSettings | undefined, checkCaptureState: () => Promise<void>): Promise<string> {
  // Short delays still need to respect Chrome's limit of two capture calls per second.
  const delay = Math.max(settings?.delayMs ?? DEFAULT_PREVIEW_CAPTURE.delayMs, lastCaptureStartedAt + 500 - Date.now());
  await new Promise((resolve) => setTimeout(resolve, delay));
  await checkCaptureState();
  lastCaptureStartedAt = Date.now();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const screenshot = await Promise.race([
    browser.tabs.captureVisibleTab(windowId, { format: 'png' }).catch(() => undefined),
    new Promise<undefined>((resolve) => {
      timeout = setTimeout(() => resolve(undefined), LOAD_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timeout));
  await checkCaptureState();
  if (!screenshot) throw new Error(t('Chrome did not provide a screenshot for the preview.', 'Chrome не предоставил кадр для превью.'));
  return await fetch(screenshot).then((response) => response.blob()).then((image) => encodePreview(image, settings))
    .catch(() => { throw new Error(t('Could not process the screenshot for the preview.', 'Не удалось обработать кадр для превью.')); });
}

export async function isVisitedPageReady(tabId: number, windowId: number, target: URL): Promise<boolean> {
  const [tab, window] = await Promise.all([browser.tabs.get(tabId), browser.windows.get(windowId)])
    .catch(() => []);
  return tab?.id === tabId && tab.windowId === windowId && !tab.incognito && tab.active &&
    tab.status === 'complete' && !tab.pendingUrl && isExactPreviewPage(target, tab.url) &&
    window?.id === windowId && window.type === 'normal' && window.focused;
}

export async function captureVisitedPreview(
  tabId: number, windowId: number, target: URL, settings: PreviewSettings | undefined, isCurrent: () => Promise<boolean>,
): Promise<string> {
  let changed = false;
  const onActivated: Parameters<typeof browser.tabs.onActivated.addListener>[0] = (info) => {
    if (info.windowId === windowId && info.tabId !== tabId) changed = true;
  };
  const onUpdated: Parameters<typeof browser.tabs.onUpdated.addListener>[0] = (id, info) => {
    if (id === tabId && info.url !== undefined && !isExactPreviewPage(target, info.url)) changed = true;
  };
  const onFocusChanged = (focusedWindowId: number) => {
    if (focusedWindowId !== windowId) changed = true;
  };
  browser.tabs.onActivated.addListener(onActivated);
  browser.tabs.onUpdated.addListener(onUpdated);
  browser.windows.onFocusChanged.addListener(onFocusChanged);
  try {
    const documentId = await readPreviewDocumentId(tabId);
    const checkCaptureState = async () => {
      if (await readPreviewDocumentId(tabId) !== documentId || !(await isCurrent()) ||
        !(await isVisitedPageReady(tabId, windowId, target)) || changed) {
        throw new Error(pageChangedMessage());
      }
    };
    return await captureFrame(windowId, settings, checkCaptureState);
  } finally {
    browser.windows.onFocusChanged.removeListener(onFocusChanged);
    browser.tabs.onUpdated.removeListener(onUpdated);
    browser.tabs.onActivated.removeListener(onActivated);
  }
}

interface CaptureTab {
  windowId: number;
  tabId: number;
  checkWindow(): Promise<void>;
}

export type AutomaticPreviewCapture = (target: URL, settings?: PreviewSettings) => Promise<string>;

async function getActiveCaptureTab({ windowId, tabId }: CaptureTab) {
  const tab = await browser.tabs.get(tabId).catch(() => undefined);
  if (!tab?.active || tab.windowId !== windowId || tab.id !== tabId) {
    throw new Error(tabChanged());
  }
  return tab;
}

async function waitForLoadedUrl(getTab: () => ReturnType<typeof getActiveCaptureTab>, accept: (url: string) => boolean) {
  const deadline = Date.now() + LOAD_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const tab = await getTab();
    if (tab.status === 'complete' && tab.url && !tab.pendingUrl && accept(tab.url)) {
      return tab.url;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(t('The page took too long to load for capture.', 'Страница не успела загрузиться для снимка.'));
}

async function captureInTab(target: URL, settings: PreviewSettings | undefined, capture: CaptureTab, idleUrl?: string) {
  const { windowId, tabId, checkWindow } = capture;
  const getTab = async () => {
    if (idleUrl) await checkWindow();
    return getActiveCaptureTab(capture);
  };
  const initialTab = await getTab();
  if (idleUrl && (initialTab.url !== idleUrl || initialTab.pendingUrl || initialTab.status !== 'complete')) {
    throw new Error(tabChanged());
  }
  await browser.tabs.update(tabId, { url: target.href, muted: true })
    .catch(() => { throw new Error(t('Chrome could not open the page for the preview.', 'Chrome не открыл страницу для превью.')); });

  const loadedUrl = await waitForLoadedUrl(getTab, (url) => url !== 'about:blank' && url !== idleUrl);
  if (!isPreviewPage(target, loadedUrl)) {
    throw new Error(t('The page redirected to another site. Check the dial URL.', 'Страница перенаправила на другой сайт. Проверьте адрес карточки.'));
  }

  let activeTabChanged = false;
  let pageChanged = false;
  const onActivated: Parameters<typeof browser.tabs.onActivated.addListener>[0] = (info) => {
    if (info.windowId === windowId && info.tabId !== tabId) activeTabChanged = true;
  };
  const onUpdated: Parameters<typeof browser.tabs.onUpdated.addListener>[0] = (id, info) => {
    if (id === tabId && info.url !== undefined && info.url !== loadedUrl) pageChanged = true;
  };

  browser.tabs.onActivated.addListener(onActivated);
  browser.tabs.onUpdated.addListener(onUpdated);
  try {
    const documentId = await readPreviewDocumentId(tabId);
    const checkCaptureState = async () => {
      const currentDocumentId = await readPreviewDocumentId(tabId);
      if (!idleUrl) await checkWindow();
      const tab = await getTab();
      if (activeTabChanged) throw new Error(tabChanged());
      if (pageChanged || currentDocumentId !== documentId || tab.url !== loadedUrl ||
        tab.pendingUrl || tab.status !== 'complete') {
        throw new Error(pageChangedMessage());
      }
    };
    const preview = await captureFrame(windowId, settings, checkCaptureState);
    if (!idleUrl) return { preview };

    try {
      await checkCaptureState();
      const [injection] = await browser.scripting.executeScript({
        target: { tabId, documentIds: [documentId] },
        world: 'ISOLATED',
        func: (expectedUrl: string, idleUrl: string) => {
          if (location.href !== expectedUrl) return false;
          location.replace(idleUrl);
          return true;
        },
        args: [loadedUrl, idleUrl],
      });
      if (injection?.frameId === 0 && injection.result === true) {
        const parkedUrl = await waitForLoadedUrl(getTab, (url) => url !== loadedUrl);
        return { preview, parked: parkedUrl === idleUrl && !activeTabChanged };
      }
    } catch {
      // The captured image is valid even when Chrome cannot park its tab.
    }
    return { preview, parked: false };
  } finally {
    browser.tabs.onActivated.removeListener(onActivated);
    browser.tabs.onUpdated.removeListener(onUpdated);
  }
}

async function openAutomaticCaptureWindow(idleUrl: string) {
  const captureWindow = await browser.windows.create({ url: idleUrl, ...AUTOMATIC_CAPTURE_WINDOW_OPTIONS });
  const windowId = captureWindow?.id;
  const tabId = captureWindow?.tabs?.[0]?.id;
  if (!captureWindow || windowId === undefined || tabId === undefined) {
    throw new Error(t('Chrome could not open the preview capture window.', 'Chrome не открыл окно захвата превью.'));
  }

  let wasFocused = captureWindow.focused;
  let wasDetached = false;
  const onFocusChanged = (focusedWindowId: number) => {
    if (focusedWindowId === windowId) wasFocused = true;
  };
  const onDetached = (detachedTabId: number) => {
    if (detachedTabId === tabId) wasDetached = true;
  };
  browser.windows.onFocusChanged.addListener(onFocusChanged);
  browser.tabs.onDetached.addListener(onDetached);

  const close = async () => {
    browser.windows.onFocusChanged.removeListener(onFocusChanged);
    browser.tabs.onDetached.removeListener(onDetached);
    // Closing just the tab we created leaves any other tabs in the window alone.
    await browser.tabs.remove(tabId).catch(() => {});
  };
  const getCaptureWindow = async () => {
    const current = await browser.windows.get(windowId).catch(() => undefined);
    if (wasFocused || current?.focused) throw new Error(windowFocused());
    if (wasDetached) throw new Error(tabChanged());
    if (current?.id !== windowId || current.type !== AUTOMATIC_CAPTURE_WINDOW_OPTIONS.type) throw new Error(tabChanged());
    return current;
  };
  const checkWindow = async () => {
    if ((await getCaptureWindow()).state !== 'minimized') {
      throw new Error(t('The capture window is unavailable in minimized mode.', 'Окно захвата недоступно в свёрнутом режиме.'));
    }
  };
  const capture = { windowId, tabId, checkWindow, close };
  try {
    const loadedUrl = await waitForLoadedUrl(async () => {
      await getCaptureWindow();
      return getActiveCaptureTab(capture);
    }, (url) => url !== 'about:blank');
    if (loadedUrl !== idleUrl) throw new Error(tabChanged());
    if ((await getCaptureWindow()).state !== 'minimized') {
      await browser.windows.update(windowId, { state: 'minimized' });
    }
    await checkWindow();
    return capture;
  } catch (error) {
    await close();
    throw error;
  }
}

export async function withAutomaticPreviewSession<T>(run: (capture: AutomaticPreviewCapture) => Promise<T>): Promise<T> {
  let captureWindow: Awaited<ReturnType<typeof openAutomaticCaptureWindow>> | undefined;
  const close = async () => {
    const current = captureWindow;
    captureWindow = undefined;
    await current?.close();
  };
  const capture: AutomaticPreviewCapture = async (target, settings) => {
    const idleUrl = browser.runtime.getURL('/idle.html');
    try {
      captureWindow ??= await openAutomaticCaptureWindow(idleUrl);
      const { preview, parked } = await captureInTab(target, settings, captureWindow, idleUrl);
      if (!parked) await close();
      return preview;
    } catch (error) {
      await close();
      throw error;
    }
  };
  try {
    return await run(capture);
  } finally {
    await close();
  }
}

export async function capturePreview(
  target: URL, focused: boolean, settings?: PreviewSettings, automaticCapture?: AutomaticPreviewCapture,
): Promise<string> {
  if (!focused) {
    return automaticCapture
      ? automaticCapture(target, settings)
      : withAutomaticPreviewSession((capture) => capture(target, settings));
  }

  const mainWindow = await browser.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => undefined);
  let bounds: { width: number; height: number; left?: number; top?: number } = { width: 1024, height: 768 };
  if (mainWindow && mainWindow.state !== 'minimized') {
    const { left, top, width, height } = mainWindow;
    if (left !== undefined && top !== undefined && width !== undefined && width > 0 && height !== undefined && height > 0) {
      const captureWidth = Math.min(bounds.width, width);
      const captureHeight = Math.min(bounds.height, height);
      bounds = {
        width: captureWidth,
        height: captureHeight,
        left: left + Math.floor((width - captureWidth) / 2),
        top: top + Math.floor((height - captureHeight) / 2),
      };
    }
  }

  const defaultPlacement = {
    url: 'about:blank',
    type: 'normal' as const,
    focused: true,
    width: bounds.width,
    height: bounds.height,
  };
  const captureWindow = await browser.windows.create({ ...defaultPlacement, ...bounds }).catch((error: unknown) => {
    if (bounds.left === undefined || bounds.top === undefined || !(error instanceof Error) ||
      error.message !== 'Invalid value for bounds. Bounds must be at least 50% within visible screen space.') {
      return undefined;
    }
    return browser.windows.create(defaultPlacement).catch(() => undefined);
  });
  const windowId = captureWindow?.id;
  const tabId = captureWindow?.tabs?.[0]?.id;
  if (!captureWindow || windowId === undefined || tabId === undefined) {
    throw new Error(t('Chrome could not open the preview capture window.', 'Chrome не открыл окно захвата превью.'));
  }

  const checkWindow = async () => {
    const current = await browser.windows.get(windowId).catch(() => undefined);
    if (current?.id !== windowId || current.type !== 'normal' || current.state !== 'normal') {
      throw new Error(t('The capture window is unavailable in normal mode.', 'Окно захвата недоступно в обычном режиме.'));
    }
  };

  try {
    const { preview } = await captureInTab(target, settings, { windowId, tabId, checkWindow });
    return preview;
  } finally {
    // Closing just the tab we created leaves any other tabs in the window alone.
    await browser.tabs.remove(tabId).catch(() => {});
  }
}
