import { parseDialUrl, type Dial, type SpeedDialData } from './speedDial.ts';

export const AUTOMATIC_CAPTURE_WINDOW_OPTIONS = { type: 'normal', state: 'minimized', focused: false } as const;

export type PreviewTrigger = 'manual' | 'new' | 'scheduled' | 'batch' | 'visit';

export interface PreviewResult {
  ok: boolean;
  error?: string;
  preview?: string;
}

export function shouldFocusPreview(trigger: PreviewTrigger): boolean {
  return trigger === 'manual' || trigger === 'batch';
}

export function canRefreshPreview(
  data: SpeedDialData,
  dial: Dial,
  trigger: PreviewTrigger,
  now = Date.now(),
): boolean {
  if (trigger === 'manual') {
    return true;
  }
  if (data.autoPreviewBlocked || dial.previewLocked) {
    return false;
  }
  if (trigger === 'visit') {
    return dial.previewRetryPending === true;
  }
  if (trigger === 'new' || trigger === 'batch') {
    return true;
  }
  const lastAttempt = Math.max(dial.lastPreviewAt ?? 0, dial.lastPreviewAttemptAt ?? 0);
  return dial.intervalMinutes !== undefined && now - lastAttempt >= dial.intervalMinutes * 60_000;
}

export function isExactPreviewPage(target: URL, url?: string): boolean {
  return url !== undefined && parseDialUrl(url)?.href === target.href;
}

export function batchPreviewTargets(data: SpeedDialData, groupId?: string) {
  const jobs: { id: string; groupId: string }[] = [];
  let locked = 0;
  for (const group of data.groups) {
    if (groupId !== undefined && group.id !== groupId) continue;
    for (const dial of group.dials) {
      if (dial.previewLocked) locked++;
      else if (canRefreshPreview(data, dial, 'batch')) jobs.push({ id: dial.id, groupId: group.id });
    }
  }
  return { jobs, locked };
}

export function setBatchPreviewLock(data: SpeedDialData, groupId: string | undefined, locked: boolean): SpeedDialData {
  let changed = false;
  const groups = data.groups.map((group) => {
    if ((groupId !== undefined && group.id !== groupId) ||
      !group.dials.some((dial) => Boolean(dial.previewLocked) !== locked)) {
      return group;
    }
    changed = true;
    return {
      ...group,
      dials: group.dials.map((dial) => Boolean(dial.previewLocked) === locked ? dial : { ...dial, previewLocked: locked }),
    };
  });
  return changed ? { ...data, groups } : data;
}

export function isPreviewPage(target: URL, url: string): boolean {
  const page = parseDialUrl(url);
  return page !== undefined && (page.origin === target.origin || (
    target.protocol === 'http:' && page.protocol === 'https:' &&
    target.hostname === page.hostname && !target.port && !page.port
  ));
}
