import { browser } from 'wxt/browser';
import { t } from './i18n';
import { encodePreview } from './previewImage';
import { isExactPreviewPage, isPreviewPage } from './previewPolicy';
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
    if (id === tabId && (info.url !== undefined || info.status === 'loading')) changed = true;
  };
  const onFocusChanged = (focusedWindowId: number) => {
    if (focusedWindowId !== windowId) changed = true;
  };
  const checkCaptureState = async () => {
    if (!(await isCurrent()) || !(await isVisitedPageReady(tabId, windowId, target)) || changed) {
      throw new Error(pageChangedMessage());
    }
  };

  browser.tabs.onActivated.addListener(onActivated);
  browser.tabs.onUpdated.addListener(onUpdated);
  browser.windows.onFocusChanged.addListener(onFocusChanged);
  try {
    return await captureFrame(windowId, settings, checkCaptureState);
  } finally {
    browser.windows.onFocusChanged.removeListener(onFocusChanged);
    browser.tabs.onUpdated.removeListener(onUpdated);
    browser.tabs.onActivated.removeListener(onActivated);
  }
}

export async function capturePreview(target: URL, focused: boolean, settings?: PreviewSettings): Promise<string> {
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
    focused,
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

  let wasFocused = !focused && captureWindow.focused;
  const onFocusChanged = (focusedWindowId: number) => {
    if (focusedWindowId === windowId) {
      wasFocused = true;
    }
  };
  const getCaptureTab = async () => {
    const tab = await browser.tabs.get(tabId).catch(() => undefined);
    if (wasFocused) throw new Error(windowFocused());
    if (!tab?.active || tab.windowId !== windowId || tab.id !== tabId) {
      throw new Error(tabChanged());
    }
    return tab;
  };

  if (!focused) browser.windows.onFocusChanged.addListener(onFocusChanged);
  try {
    await getCaptureTab();
    await browser.tabs.update(tabId, { url: target.href, muted: true })
      .catch(() => { throw new Error(t('Chrome could not open the page for the preview.', 'Chrome не открыл страницу для превью.')); });

    const deadline = Date.now() + LOAD_TIMEOUT_MS;
    let loadedUrl: string | undefined;
    while (Date.now() < deadline) {
      const tab = await getCaptureTab();
      if (tab.status === 'complete' && tab.url && tab.url !== 'about:blank' && !tab.pendingUrl) {
        loadedUrl = tab.url;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (!loadedUrl) {
      throw new Error(t('The page took too long to load for capture.', 'Страница не успела загрузиться для снимка.'));
    }
    if (!isPreviewPage(target, loadedUrl)) {
      throw new Error(t('The page redirected to another site. Check the dial URL.', 'Страница перенаправила на другой сайт. Проверьте адрес карточки.'));
    }

    let activeTabChanged = false;
    let pageChanged = false;
    const onActivated: Parameters<typeof browser.tabs.onActivated.addListener>[0] = (info) => {
      if (info.windowId === windowId && info.tabId !== tabId) {
        activeTabChanged = true;
      }
    };
    const onUpdated: Parameters<typeof browser.tabs.onUpdated.addListener>[0] = (id, info) => {
      if (id === tabId && (info.url !== undefined || info.status === 'loading')) {
        pageChanged = true;
      }
    };
    const checkCaptureState = async () => {
      const currentWindow = await browser.windows.get(windowId).catch(() => undefined);
      if (wasFocused || (!focused && currentWindow?.focused)) throw new Error(windowFocused());
      if (!currentWindow || currentWindow.id !== windowId || currentWindow.type !== 'normal' || currentWindow.state !== 'normal') {
        throw new Error(t('The capture window is unavailable in normal mode.', 'Окно захвата недоступно в обычном режиме.'));
      }
      const tab = await getCaptureTab();
      if (activeTabChanged) throw new Error(tabChanged());
      if (pageChanged || tab.url !== loadedUrl || tab.pendingUrl || tab.status !== 'complete') {
        throw new Error(pageChangedMessage());
      }
    };

    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onUpdated.addListener(onUpdated);
    try {
      return await captureFrame(windowId, settings, checkCaptureState);
    } finally {
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onUpdated.removeListener(onUpdated);
    }
  } finally {
    if (!focused) browser.windows.onFocusChanged.removeListener(onFocusChanged);
    // Closing just the tab we created leaves any other tabs in the window alone.
    await browser.tabs.remove(tabId).catch(() => {});
  }
}
