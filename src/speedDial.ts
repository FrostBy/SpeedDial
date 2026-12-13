import { isAppearanceSettings, type AppearanceSettings } from './appearance.ts';
import { isBehaviorSettings, type BehaviorSettings } from './behavior.ts';
import type { TrashEntry } from './behaviorTrash.ts';
import { t } from './i18n.ts';
import { LABEL_SIZE_MAX, LABEL_SIZE_MIN } from './labels.ts';
import { isLayoutSettings, type LayoutSettings } from './layout.ts';
import { isPreviewSettings, type PreviewSettings } from './previewSettings.ts';

export interface Dial {
  id: string;
  title: string;
  url: string;
  preview?: string;
  previewLocked?: boolean;
  intervalMinutes?: number;
  lastPreviewAt?: number;
  lastPreviewAttemptAt?: number;
  previewRetryPending?: boolean;
}

export interface Group {
  id: string;
  name: string;
  dials: Dial[];
  background?: string;
}

export interface SpeedDialData {
  version: 1;
  groups: Group[];
  background?: string;
  autoPreviewBlocked?: boolean;
  backup?: { intervalMinutes: number; keep: number };
  labels?: { visible: boolean; size: number; color: string; bold?: boolean };
  urlLabels?: SpeedDialData['labels'];
  layout?: LayoutSettings;
  appearance?: AppearanceSettings;
  behavior?: BehaviorSettings;
  previewSettings?: PreviewSettings;
  trash?: TrashEntry[];
}

export function withDefaultGroup(groups: Group[], id = 'speed-dial-main'): Group[] {
  return groups.length ? groups : [{ id, name: t('Home', 'Главная'), dials: [] }];
}

export function parseDialUrl(value: string): URL | undefined {
  try {
    const url = new URL(value.trim());
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) {
      return url;
    }
  } catch {
    return undefined;
  }
}

export function isRasterDataUrl(value: unknown): value is string {
  return typeof value === 'string' && /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isBackup(value: unknown): value is SpeedDialData['backup'] {
  return isRecord(value) && isPositiveInteger(value.intervalMinutes) && isPositiveInteger(value.keep);
}

function isLabels(value: unknown): value is SpeedDialData['labels'] {
  return isRecord(value) && typeof value.visible === 'boolean' &&
    isPositiveInteger(value.size) && value.size >= LABEL_SIZE_MIN && value.size <= LABEL_SIZE_MAX &&
    typeof value.color === 'string' && (value.color === 'auto' || /^#[0-9a-f]{6}$/i.test(value.color)) &&
    (value.bold === undefined || typeof value.bold === 'boolean');
}

function isDial(value: unknown): value is Dial {
  return isRecord(value) && isText(value.id) && isText(value.title) &&
    typeof value.url === 'string' && parseDialUrl(value.url) !== undefined &&
    (value.preview === undefined || isRasterDataUrl(value.preview)) &&
    (value.previewLocked === undefined || typeof value.previewLocked === 'boolean') &&
    (value.intervalMinutes === undefined || isPositiveInteger(value.intervalMinutes)) &&
    (value.lastPreviewAt === undefined || isTimestamp(value.lastPreviewAt)) &&
    (value.lastPreviewAttemptAt === undefined || isTimestamp(value.lastPreviewAttemptAt)) &&
    (value.previewRetryPending === undefined || typeof value.previewRetryPending === 'boolean');
}

function isGroup(value: unknown): value is Group {
  return isRecord(value) && isText(value.id) && isText(value.name) &&
    Array.isArray(value.dials) && value.dials.every(isDial) &&
    (value.background === undefined || isRasterDataUrl(value.background));
}

function isTrashEntry(value: unknown): value is TrashEntry {
  if (!isRecord(value) || !isText(value.id) || !isTimestamp(value.index) || !isTimestamp(value.deletedAt)) return false;
  if (value.kind === 'dial') return isText(value.groupId) && isDial(value.dial);
  if (value.kind !== 'group' || !isGroup(value.group)) return false;
  const ids = value.group.dials.map((dial) => dial.id);
  return new Set(ids).size === ids.length;
}

export function decodeSpeedDial(value: unknown): SpeedDialData {
  if (value === undefined) {
    return { version: 1, groups: [] };
  }

  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.groups) || !value.groups.every(isGroup) ||
    (value.background !== undefined && !isRasterDataUrl(value.background)) ||
    (value.autoPreviewBlocked !== undefined && typeof value.autoPreviewBlocked !== 'boolean') ||
    (value.backup !== undefined && !isBackup(value.backup)) ||
    (value.labels !== undefined && !isLabels(value.labels)) ||
    (value.urlLabels !== undefined && !isLabels(value.urlLabels)) ||
    (value.layout !== undefined && !isLayoutSettings(value.layout)) ||
    (value.appearance !== undefined && !isAppearanceSettings(value.appearance)) ||
    (value.behavior !== undefined && !isBehaviorSettings(value.behavior)) ||
    (value.previewSettings !== undefined && !isPreviewSettings(value.previewSettings)) ||
    (value.trash !== undefined && (!Array.isArray(value.trash) || !value.trash.every(isTrashEntry) ||
      new Set(value.trash.map(({ id }) => id)).size !== value.trash.length))) {
    throw new Error('Invalid SpeedDial data');
  }

  const groups: Group[] = value.groups;
  const groupIds = groups.map((group) => group.id);
  const dialIds = groups.flatMap((group) => group.dials.map((dial) => dial.id));
  if (new Set(groupIds).size !== groupIds.length || new Set(dialIds).size !== dialIds.length) {
    throw new Error('Duplicate SpeedDial ID');
  }

  return {
    version: 1,
    groups,
    ...(value.background === undefined ? {} : { background: value.background }),
    ...(value.autoPreviewBlocked === undefined ? {} : { autoPreviewBlocked: value.autoPreviewBlocked }),
    ...(value.backup === undefined ? {} : { backup: value.backup }),
    ...(value.labels === undefined ? {} : { labels: value.labels }),
    ...(value.urlLabels === undefined ? {} : { urlLabels: value.urlLabels }),
    ...(value.layout === undefined ? {} : { layout: value.layout }),
    ...(value.appearance === undefined ? {} : { appearance: value.appearance }),
    ...(value.behavior === undefined ? {} : { behavior: value.behavior }),
    ...(value.previewSettings === undefined ? {} : { previewSettings: value.previewSettings }),
    ...(value.trash === undefined ? {} : { trash: value.trash }),
  };
}
