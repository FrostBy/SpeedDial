import { DEFAULT_APPEARANCE, type AppearanceSettings } from './appearance.ts';
import { t } from './i18n.ts';
import { DEFAULT_LABELS, DEFAULT_URL_LABELS } from './labels.ts';
import { DEFAULT_LAYOUT } from './layout.ts';
import { DEFAULT_PREVIEW_CAPTURE } from './previewSettings.ts';
import { withDefaultGroup, type SpeedDialData } from './speedDial.ts';

export interface SettingsProps {
  data: SpeedDialData;
  onChange: (next: SpeedDialData) => void;
  onInvalid?: (invalid: boolean) => void;
}

export const SETTINGS_SECTIONS = [
  { id: 'behavior', title: () => t('General', 'Основные') },
  { id: 'layout', title: () => t('Grid', 'Сетка') },
  { id: 'tiles', title: () => t('Tiles', 'Плитки') },
  { id: 'labels', title: () => t('Labels', 'Подписи') },
  { id: 'groups', title: () => t('Groups', 'Группы') },
  { id: 'background', title: () => t('Background', 'Фон') },
  { id: 'preview', title: () => t('Previews', 'Превью') },
  { id: 'data', title: () => t('Data', 'Данные') },
  { id: 'trash', title: () => t('Trash', 'Корзина') },
] as const;

export type SettingsSection = typeof SETTINGS_SECTIONS[number]['id'];

export function settingsSection(route: string): SettingsSection {
  if (route === 'appearance') return 'tiles';
  if (route === 'import' || route === 'backup') return 'data';
  return SETTINGS_SECTIONS.find(({ id }) => id === route)?.id ?? 'behavior';
}

const appearanceFields: Partial<Record<SettingsSection, (keyof AppearanceSettings)[]>> = {
  behavior: ['theme'],
  tiles: ['tileRadius', 'tileBorder', 'tileShadow', 'tileOpacity', 'previewBacking', 'faviconPosition', 'dialControls'],
  labels: ['titlePosition', 'urlPosition'],
  groups: ['groupFont', 'groupFontSize', 'groupBold', 'groupBackground', 'activeGroupBackground'],
  background: ['backgroundMode', 'backgroundColor', 'backgroundColorEnd', 'backgroundFit', 'backgroundDim', 'backgroundBlur'],
};

const behaviorFields = ['language', 'startup', 'startupGroupId', 'linkOpening', 'confirmDeletion'] as const;
const behaviorDefaults = { language: 'auto', startup: 'first', linkOpening: 'current', confirmDeletion: true } as const;
const layoutFields = [
  'mode', 'columns', 'widthUnit', 'width', 'paddingTop', 'paddingSide', 'alignment', 'scroll',
  'columnGap', 'rowGap', 'placeholders', 'tileWidth', 'ratio', 'ratioWidth', 'ratioHeight',
] as const;
const previewFields = ['delayMs', 'width', 'height', 'quality', 'newDialPreviewLocked', 'newDialIntervalMinutes'] as const;
const previewDefaults = { ...DEFAULT_PREVIEW_CAPTURE, newDialPreviewLocked: false };
const labelFields = ['visible', 'size', 'color', 'bold'] as const;
const backupFields = ['intervalMinutes', 'keep'] as const;
type DraftObjectKey = 'appearance' | 'behavior' | 'labels' | 'urlLabels' | 'layout' | 'previewSettings';

function patchFields<T extends object>(
  target: T, before: T, after: T, keys: readonly (keyof T)[],
): T {
  let patched = target;
  for (const key of keys) {
    if (Object.is(before[key], after[key]) || Object.is(target[key], after[key])) continue;
    if (patched === target) patched = { ...target };
    if (after[key] === undefined) delete patched[key];
    else patched[key] = after[key];
  }
  return patched;
}

function patchOptionalFields<K extends DraftObjectKey, T extends NonNullable<SpeedDialData[K]>>(
  key: K, current: SpeedDialData, before: SpeedDialData, after: SpeedDialData,
  defaults: T, keys: readonly (keyof T)[],
): SpeedDialData {
  const target = (current[key] ?? defaults) as T;
  const previous = { ...defaults, ...before[key] };
  const edited = { ...defaults, ...after[key] };
  const changed = keys.filter((field) => !Object.is(target[field] ?? defaults[field], edited[field]));
  const updated = patchFields(target, previous, edited, changed);
  return updated === target ? current : { ...current, [key]: updated };
}

export function patchSettings(
  current: SpeedDialData, before: SpeedDialData, after: SpeedDialData, section: SettingsSection,
): SpeedDialData {
  const fields = appearanceFields[section];
  const next = fields ? patchOptionalFields('appearance', current, before, after, DEFAULT_APPEARANCE, fields) : current;
  switch (section) {
    case 'behavior':
      return patchOptionalFields<'behavior', NonNullable<SpeedDialData['behavior']>>(
        'behavior', next, before, after, behaviorDefaults, behaviorFields,
      );
    case 'layout':
      return patchOptionalFields('layout', next, before, after, DEFAULT_LAYOUT, layoutFields);
    case 'labels': {
      const withTitle = patchOptionalFields('labels', next, before, after, DEFAULT_LABELS, labelFields);
      return patchOptionalFields('urlLabels', withTitle, before, after, DEFAULT_URL_LABELS, labelFields);
    }
    case 'background': {
      const withBackground = patchFields(next, before, after, ['background']);
      const previousImages = new Map(withDefaultGroup(before.groups).map((group) => [group.id, group.background]));
      const editedImages = new Map(withDefaultGroup(after.groups).map((group) => [group.id, group.background]));
      const groups = withDefaultGroup(withBackground.groups);
      const updatedGroups = groups.map((group) => {
        const background = editedImages.get(group.id);
        if (!editedImages.has(group.id) || background === previousImages.get(group.id) || background === group.background) return group;
        const updated = { ...group };
        if (background === undefined) delete updated.background;
        else updated.background = background;
        return updated;
      });
      return updatedGroups.some((group, index) => group !== groups[index]) ? { ...withBackground, groups: updatedGroups } : withBackground;
    }
    case 'preview': {
      const paused = after.autoPreviewBlocked === true;
      const withPause = paused === (before.autoPreviewBlocked === true) || paused === (next.autoPreviewBlocked === true)
        ? next : { ...next, autoPreviewBlocked: paused || undefined };
      return patchOptionalFields<'previewSettings', NonNullable<SpeedDialData['previewSettings']>>(
        'previewSettings', withPause, before, after, previewDefaults, previewFields,
      );
    }
    case 'data': {
      if (!before.backup || !after.backup || !next.backup) {
        return backupFields.every((key) => Object.is(before.backup?.[key], after.backup?.[key]))
          ? next : { ...next, backup: after.backup };
      }
      const backup = patchFields(next.backup, before.backup, after.backup, backupFields);
      return backup === next.backup ? next : { ...next, backup };
    }
    default:
      return next;
  }
}

export function resetSettings(data: SpeedDialData, section: SettingsSection, groupId?: string): SpeedDialData {
  const next = { ...data, appearance: DEFAULT_APPEARANCE };
  switch (section) {
    case 'behavior':
      return { ...next, behavior: behaviorDefaults };
    case 'layout':
      return { ...next, layout: DEFAULT_LAYOUT };
    case 'labels':
      return { ...next, labels: DEFAULT_LABELS, urlLabels: DEFAULT_URL_LABELS };
    case 'background':
      return groupId
        ? { ...data, groups: data.groups.map((group) => group.id === groupId ? { ...group, background: undefined } : group) }
        : { ...next, background: undefined };
    case 'preview':
      return { ...next, autoPreviewBlocked: undefined, previewSettings: previewDefaults };
    case 'data':
      return { ...next, backup: undefined };
    default:
      return next;
  }
}
