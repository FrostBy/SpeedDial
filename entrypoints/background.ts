import { browser } from 'wxt/browser';
import { autoBackup } from '../src/backup';
import { pruneTrash } from '../src/behaviorTrash';
import { setLanguage, t } from '../src/i18n';
import {
  capturePreview, captureVisitedPreview, hasPreviewPermission, isVisitedPageReady,
  previewAccessCheckFailed, previewAccessRestricted, withAutomaticPreviewSession, type AutomaticPreviewCapture,
} from '../src/previewCapture';
import { canRefreshPreview, isExactPreviewPage, shouldFocusPreview, type PreviewResult, type PreviewTrigger } from '../src/previewPolicy';
import { previewVisitsInWindow, readPreviewVisit, removePreviewVisit, writePreviewVisit, type PreviewVisit } from '../src/previewVisit';
import { parseDialUrl, type SpeedDialData } from '../src/speedDial';
import { readSpeedDial, updateSpeedDial, watchSpeedDial } from '../src/storage';

const MAINTENANCE_ALARM = 'speedDialMaintenance';

type VisitMode = 'current' | 'new' | 'background';

async function readLocalizedSpeedDial(): Promise<SpeedDialData> {
  const data = await readSpeedDial();
  setLanguage(data.behavior?.language);
  return data;
}

function findDial(data: SpeedDialData, id: string, groupId?: string) {
  return data.groups.filter((group) => groupId === undefined || group.id === groupId)
    .flatMap((group) => group.dials).find((candidate) => candidate.id === id);
}

function signalPreviewProgress(id: string, busy: boolean) {
  void browser.runtime.sendMessage({ type: 'previewProgress', id, busy }).catch(() => undefined);
}

export default defineBackground(() => {
  let previewQueue: Promise<unknown> = Promise.resolve();
  let refreshingSchedule = false;
  const queuedVisits = new Set<string>();

  function enqueuePreview(
    id: string, trigger: PreviewTrigger, groupId?: string, visit?: PreviewVisit, automaticCapture?: AutomaticPreviewCapture,
  ): Promise<PreviewResult> {
    const job = previewQueue.then(async () => {
      const data = await readLocalizedSpeedDial();
      const dial = findDial(data, id, groupId);
      if (!dial) {
        return { ok: false, error: t('The dial was deleted.', 'Карточка удалена.') };
      }
      if (!canRefreshPreview(data, dial, trigger)) {
        return { ok: false, error: t(
          'Automatic refresh is disabled or not due yet.',
          'Автоматическое обновление сейчас отключено или ещё не запланировано.',
        ) };
      }
      const target = parseDialUrl(dial.url);
      if (!target) {
        return { ok: false, error: t('Check the dial URL.', 'Проверьте адрес карточки.') };
      }
      const allowed = await hasPreviewPermission().catch(() => undefined);
      if (!allowed) {
        return { ok: false, error: allowed === false ? previewAccessRestricted() : previewAccessCheckFailed() };
      }

      const isCurrentVisit = async () => {
        if (!visit || (await readPreviewVisit(visit.tabId))?.token !== visit.token) return false;
        const current = await readSpeedDial();
        const latest = findDial(current, id);
        return !!latest && latest.lastPreviewAttemptAt === visit.attemptAt &&
          isExactPreviewPage(target, latest.url) && canRefreshPreview(current, latest, 'visit');
      };
      if (visit && (target.href !== visit.url || !(await isCurrentVisit()) ||
        !(await isVisitedPageReady(visit.tabId, visit.windowId, target)))) {
        return { ok: false };
      }

      signalPreviewProgress(id, true);
      try {
        const request = visit
          ? captureVisitedPreview(visit.tabId, visit.windowId, target, data.previewSettings, isCurrentVisit)
          : capturePreview(target, shouldFocusPreview(trigger), data.previewSettings, automaticCapture);
        const capture = await request.then(
          (preview) => ({ preview, error: undefined }),
          (error: unknown) => ({
            preview: undefined,
            error: error instanceof Error ? error.message : t('Could not create a preview.', 'Не удалось создать превью.'),
          }),
        );
        if (visit && (!capture.preview || !(await isCurrentVisit()) ||
          !(await isVisitedPageReady(visit.tabId, visit.windowId, target)))) return { ok: false };
        const attemptAt = Date.now();

        let updated = false;
        await updateSpeedDial((current) => {
          const group = current.groups.find((candidate) =>
            (groupId === undefined || candidate.id === groupId) && candidate.dials.some((item) => item.id === id));
          const latest = group?.dials.find((candidate) => candidate.id === id);
          if (!group || !latest || latest.url !== dial.url ||
            latest.preview !== dial.preview || latest.lastPreviewAt !== dial.lastPreviewAt ||
            latest.lastPreviewAttemptAt !== dial.lastPreviewAttemptAt ||
            latest.previewRetryPending !== dial.previewRetryPending ||
            !canRefreshPreview(current, latest, trigger)) {
            return current;
          }

          updated = true;
          const replacement = {
            ...latest,
            ...(visit ? {} : { lastPreviewAttemptAt: attemptAt }),
            previewRetryPending: capture.preview ? undefined
              : trigger === 'new' || trigger === 'scheduled' ? true : latest.previewRetryPending,
            ...(capture.preview ? { preview: capture.preview, lastPreviewAt: attemptAt } : {}),
          };
          return {
            ...current,
            groups: current.groups.map((candidate) => candidate === group ? {
              ...group,
              dials: group.dials.map((item) => item === latest ? replacement : item),
            } : candidate),
          };
        }, visit ? async (_previous, changed) => {
          if (changed && (!(await isCurrentVisit()) || !(await isVisitedPageReady(visit.tabId, visit.windowId, target)))) {
            throw new Error(t('The tab changed during capture.', 'Вкладка изменилась во время захвата.'));
          }
        } : undefined);
        if (capture.error) {
          return { ok: false, error: capture.error };
        }
        return updated
          ? { ok: true, ...(trigger === 'manual' ? { preview: capture.preview } : {}) }
          : { ok: false, error: t('The dial changed during capture.', 'Карточка изменилась во время захвата.') };
      } finally {
        signalPreviewProgress(id, false);
      }
    }).catch(() => ({ ok: false, error: t('Could not save the preview.', 'Не удалось сохранить превью.') }));
    previewQueue = job;
    return job;
  }

  async function queuePreviewVisit(tabId: number, observedUrl?: string): Promise<void> {
    const visit = await readPreviewVisit(tabId);
    if (!visit) return;
    const target = new URL(visit.url);
    if (observedUrl !== undefined && !isExactPreviewPage(target, observedUrl)) {
      await removePreviewVisit(tabId, visit.token);
      return;
    }
    if (queuedVisits.has(visit.token) || !(await isVisitedPageReady(tabId, visit.windowId, target))) return;
    // A Chrome event can queue this visit while the readiness check is pending.
    if (queuedVisits.has(visit.token)) return;

    queuedVisits.add(visit.token);
    try {
      await enqueuePreview(visit.dialId, 'visit', undefined, visit);
    } finally {
      await removePreviewVisit(tabId, visit.token).finally(() => queuedVisits.delete(visit.token));
    }
  }

  async function openPreviewRetry(
    id: string, url: string, mode: VisitMode, sender: Parameters<Parameters<typeof browser.runtime.onMessage.addListener>[0]>[1],
  ): Promise<PreviewResult> {
    const data = await readLocalizedSpeedDial().catch(() => undefined);
    const newTabUrl = browser.runtime.getURL('/newtab.html');
    const target = parseDialUrl(url);
    const source = sender.tab;
    if (!target || source?.id === undefined || source.incognito || sender.id !== browser.runtime.id ||
      sender.frameId !== 0 || sender.url !== newTabUrl) {
      return { ok: false, error: t('Could not open the link from SpeedDial.', 'Не удалось открыть ссылку из SpeedDial.') };
    }

    const dial = data && findDial(data, id);
    const retry = !!(data && dial && isExactPreviewPage(target, dial.url) && canRefreshPreview(data, dial, 'visit'));
    // Let Chrome create and navigate a new tab in one operation so an intervening visit is never overwritten.
    const tab = mode === 'current' ? source :
      await browser.tabs.create({ windowId: source.windowId, active: mode === 'new', url: target.href });
    const tabId = tab.id;
    if (tabId === undefined) return { ok: false, error: t('Chrome could not open the tab.', 'Chrome не открыл вкладку.') };
    if (!retry || tab.incognito) return { ok: true };

    const visit = {
      token: crypto.randomUUID(), tabId, windowId: tab.windowId, dialId: id, url: target.href, attemptAt: dial?.lastPreviewAttemptAt,
    };
    try {
      await writePreviewVisit(visit);
      if (mode !== 'current') {
        const latest = await browser.tabs.get(tabId);
        if (latest.windowId !== visit.windowId || latest.incognito ||
          (latest.pendingUrl && !isExactPreviewPage(target, latest.pendingUrl)) ||
          (latest.url && latest.url !== 'about:blank' && !isExactPreviewPage(target, latest.url))) {
          await removePreviewVisit(tabId, visit.token);
        } else {
          void queuePreviewVisit(tabId).catch(() => undefined);
        }
      }
    } catch {
      await removePreviewVisit(tabId, visit.token).catch(() => undefined);
    }
    return { ok: true };
  }

  async function refreshScheduled(): Promise<void> {
    if (refreshingSchedule) {
      return;
    }
    refreshingSchedule = true;
    try {
      const data = await readLocalizedSpeedDial();
      if (data.autoPreviewBlocked || !(await hasPreviewPermission())) {
        return;
      }
      await withAutomaticPreviewSession(async (capture) => {
        for (const dial of data.groups.flatMap((group) => group.dials)) {
          if (canRefreshPreview(data, dial, 'scheduled')) {
            await enqueuePreview(dial.id, 'scheduled', undefined, undefined, capture);
          }
        }
      });
    } finally {
      refreshingSchedule = false;
    }
  }

  async function ensureAlarm(): Promise<void> {
    if (!(await browser.alarms.get(MAINTENANCE_ALARM))) {
      await browser.alarms.create(MAINTENANCE_ALARM, { periodInMinutes: 1 });
    }
  }

  function runBackup(): void {
    void readLocalizedSpeedDial().catch(() => undefined).then(autoBackup)
      .catch((error: unknown) => console.error('SpeedDial: backup failed', error));
  }

  function runMaintenance(): void {
    runBackup();
    void updateSpeedDial(pruneTrash).catch(() => console.error('SpeedDial: could not prune the trash.'));
  }

  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (typeof message?.id !== 'string') return;
    if (message.type === 'openPreviewRetry' && typeof message.url === 'string' &&
      (message.mode === 'current' || message.mode === 'new' || message.mode === 'background')) {
      void openPreviewRetry(message.id, message.url, message.mode, _sender)
        .then(sendResponse, () => sendResponse({ ok: false, error: t('Could not open the link.', 'Не удалось открыть ссылку.') }));
      return true;
    }
    if (message.type === 'refreshBatchPreview' && typeof message.groupId === 'string') {
      void enqueuePreview(message.id, 'batch', message.groupId).then(sendResponse);
      return true;
    }
    if (message.type === 'refreshPreview' || message.type === 'newDialPreview') {
      void enqueuePreview(message.id, message.type === 'refreshPreview' ? 'manual' : 'new').then(sendResponse);
      return true;
    }
  });
  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (change.url !== undefined || change.status === 'complete') {
      void queuePreviewVisit(tabId, change.url).catch(() => undefined);
    }
  });
  browser.tabs.onActivated.addListener(({ tabId }) => {
    void queuePreviewVisit(tabId).catch(() => undefined);
  });
  browser.tabs.onRemoved.addListener((tabId) => {
    void removePreviewVisit(tabId).catch(() => undefined);
  });
  browser.windows.onFocusChanged.addListener((windowId) => {
    if (windowId === browser.windows.WINDOW_ID_NONE) return;
    void previewVisitsInWindow(windowId).then((visits) => Promise.all(
      visits.map((visit) => queuePreviewVisit(visit.tabId)),
    )).catch(() => undefined);
  });
  browser.runtime.onInstalled.addListener(runMaintenance);
  browser.runtime.onStartup.addListener(runMaintenance);
  watchSpeedDial(runBackup);
  browser.alarms.onAlarm.addListener(({ name }) => {
    if (name === MAINTENANCE_ALARM) {
      runMaintenance();
      void refreshScheduled().catch(() => console.error('SpeedDial: scheduled preview check failed.'));
    }
  });
  void ensureAlarm().catch(() => console.error('SpeedDial: could not start the maintenance schedule.'));
});
