import { browser } from 'wxt/browser';
import { bulkUpdateSpeedDial } from './backup';
import { t } from './i18n';
import { hasPreviewPermission, previewAccessCheckFailed, previewAccessRestricted } from './previewCapture';
import { batchPreviewTargets, type PreviewResult } from './previewPolicy';
import { parseDialUrl, withDefaultGroup, type Group } from './speedDial';
import { updateSpeedDial } from './storage';

type DialOpening = 'current' | 'new' | 'background' | 'incognito';

const OPEN_FAILURES: Record<DialOpening, () => string> = {
  current: () => t('Could not open the link in the current tab.', 'Не удалось открыть ссылку в текущей вкладке.'),
  new: () => t('Could not open the link in a new tab.', 'Не удалось открыть ссылку в новой вкладке.'),
  background: () => t('Could not open the link in a background tab.', 'Не удалось открыть ссылку в фоновой вкладке.'),
  incognito: () => t('Could not open the link in Incognito mode.', 'Не удалось открыть ссылку в режиме инкогнито.'),
};
export const previewBatchPaused = () => t(
  'Batch refresh is unavailable while automatic captures are paused in the saved settings.',
  'Массовое обновление недоступно, пока действует сохранённая пауза.',
);
export const previewBatchEmpty = () => t('The selected groups have no links.', 'В выбранных группах нет ссылок.');
export const previewBatchLocked = () => t('All previews in the selected groups are locked.', 'В выбранных группах все превью закреплены.');

class BatchPreviewUnavailable extends Error {}

export async function openDialUrl(value: string, mode: DialOpening, retryId?: string): Promise<void> {
  const url = parseDialUrl(value)?.href;
  if (!url) throw new Error(t('Check the link URL.', 'Проверьте адрес ссылки.'));

  if (retryId !== undefined && mode !== 'incognito') {
    const result: { ok: boolean; error?: string } | undefined = await browser.runtime
      .sendMessage({ type: 'openPreviewRetry', id: retryId, url, mode }).catch(() => undefined);
    if (mode !== 'current') {
      if (!result?.ok) throw new Error(result?.error ?? OPEN_FAILURES[mode]());
      return;
    }
  }

  try {
    switch (mode) {
      case 'current':
        window.location.assign(url);
        break;
      case 'incognito':
        // Chrome may open the private window without exposing it to the extension.
        await browser.windows.create({ url, incognito: true });
        break;
      case 'new':
      case 'background':
        await browser.tabs.create({ url, active: mode === 'new' });
        break;
    }
  } catch {
    throw new Error(OPEN_FAILURES[mode]());
  }
}

export async function copyDialUrl(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    throw new Error(t('Could not copy the link URL.', 'Не удалось скопировать адрес ссылки.'));
  }
}

export async function openGroupDials(group: Group): Promise<void> {
  if (!group.dials.length) throw new Error(t('The group has no links.', 'В группе нет ссылок.'));

  let failed = 0;
  for (const dial of group.dials) {
    try {
      await openDialUrl(dial.url, 'background');
    } catch {
      failed++;
    }
  }
  if (failed) throw new Error(t(
    `Could not open ${failed} of ${group.dials.length} links in the background.`,
    `Не удалось открыть в фоне ${failed} из ${group.dials.length} ссылок.`,
  ));
}

export async function setStartupPolicy(policy: 'chosen' | 'last', groupId: string): Promise<void> {
  const field = policy === 'chosen' ? 'startupGroupId' : 'lastGroupId';
  const groupRemoved = new Error(t('The group is no longer available.', 'Группа больше недоступна.'));
  try {
    await updateSpeedDial((current) => {
      if (!withDefaultGroup(current.groups).some(({ id }) => id === groupId)) throw groupRemoved;
      if (current.behavior?.startup === policy && current.behavior[field] === groupId) return current;
      return { ...current, behavior: { ...current.behavior, startup: policy, [field]: groupId } };
    });
  } catch (error) {
    if (error === groupRemoved) throw error;
    throw new Error(t('Could not save the group for new tabs.', 'Не удалось сохранить группу для новой вкладки.'));
  }
}

export async function refreshDialPreview(id: string): Promise<PreviewResult> {
  const result: PreviewResult | undefined = await browser.runtime.sendMessage({ type: 'refreshPreview', id })
    .catch(() => undefined);
  return result ?? { ok: false, error: t('Could not capture a preview.', 'Не удалось создать снимок.') };
}

export async function refreshCollectionPreviews(groupId?: string, onProgress?: (message: string) => void): Promise<string> {
  onProgress?.(t('Preparing a collection snapshot…', 'Готовим снимок коллекции…'));
  const allowed = await hasPreviewPermission().catch(() => {
    throw new Error(previewAccessCheckFailed());
  });
  if (!allowed) throw new Error(previewAccessRestricted());

  let batch: ReturnType<typeof batchPreviewTargets> = { jobs: [], locked: 0 };
  try {
    await bulkUpdateSpeedDial((current) => {
      if (current.autoPreviewBlocked) throw new BatchPreviewUnavailable(previewBatchPaused());
      batch = batchPreviewTargets(current, groupId);
      if (!batch.jobs.length) throw new BatchPreviewUnavailable(batch.locked ? previewBatchLocked() : previewBatchEmpty());
      return current;
    }, { checkpointUnchanged: true });
  } catch (error) {
    if (error instanceof BatchPreviewUnavailable) throw error;
    throw new Error(t('Could not save a collection snapshot before refreshing.', 'Не удалось сохранить снимок коллекции для обновления.'));
  }

  let updated = 0;
  const { jobs, locked } = batch;
  for (const [index, job] of jobs.entries()) {
    onProgress?.(t(
      `Processed ${index} of ${jobs.length}. Keep this tab open.`,
      `Обработано ${index} из ${jobs.length}. Оставьте вкладку открытой.`,
    ));
    const result: PreviewResult | undefined = await browser.runtime
      .sendMessage({ type: 'refreshBatchPreview', ...job }).catch(() => undefined);
    if (result?.ok) updated++;
  }
  return t(
    `Updated: ${updated}. Locked: ${locked}. Skipped or failed: ${jobs.length - updated}.`,
    `Обновлено: ${updated}. Закреплено: ${locked}. Пропущено или не удалось обновить: ${jobs.length - updated}.`,
  );
}
