import type { LanguagePreference } from './i18n.ts';
import type { Dial, Group } from './speedDial.ts';

export interface BehaviorSettings {
  language?: LanguagePreference;
  startup?: 'first' | 'chosen' | 'last';
  startupGroupId?: string;
  lastGroupId?: string;
  linkOpening?: 'current' | 'new' | 'background';
  confirmDeletion?: boolean;
}

export function isBehaviorSettings(value: unknown): value is BehaviorSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { language, startup, startupGroupId, lastGroupId, linkOpening, confirmDeletion } = value as Record<string, unknown>;
  const optionalId = (id: unknown) => id === undefined || (typeof id === 'string' && id.trim().length > 0);
  return (language === undefined || language === 'auto' || language === 'en' || language === 'ru') &&
    (startup === undefined || startup === 'first' || startup === 'chosen' || startup === 'last') &&
    optionalId(startupGroupId) && optionalId(lastGroupId) &&
    (startup !== 'chosen' || startupGroupId !== undefined) &&
    (linkOpening === undefined || linkOpening === 'current' || linkOpening === 'new' || linkOpening === 'background') &&
    (confirmDeletion === undefined || typeof confirmDeletion === 'boolean');
}

export function startupGroup(groups: Group[], behavior?: BehaviorSettings): Group | undefined {
  const id = behavior?.startup === 'last' ? behavior.lastGroupId :
    behavior?.startup === 'chosen' ? behavior.startupGroupId : undefined;
  return groups.find((group) => group.id === id) ?? groups[0];
}

export interface CollectionTarget {
  groupId: string;
  dialId?: string;
}

export function moveCollectionItem(groups: Group[], source: CollectionTarget, destination: CollectionTarget): Group[] {
  const from = groups.findIndex((group) => group.id === source.groupId);
  const to = groups.findIndex((group) => group.id === destination.groupId);
  if (from < 0 || to < 0) return groups;
  if (!source.dialId) {
    return from === to || destination.dialId ? groups : reordered(groups, from, to);
  }

  const fromDial = groups[from].dials.findIndex((dial) => dial.id === source.dialId);
  const toDials = groups[to].dials;
  const toDial = destination.dialId ? toDials.findIndex((dial) => dial.id === destination.dialId)
    : toDials.length - (from === to ? 1 : 0);
  if (fromDial < 0 || toDial < 0 || (from === to && fromDial === toDial)) return groups;
  if (from === to) {
    return groups.map((group, index) => index === from ? {
      ...group, dials: reordered(group.dials, fromDial, toDial),
    } : group);
  }

  const movedDials = toDials.slice();
  movedDials.splice(toDial, 0, groups[from].dials[fromDial]);
  return groups.map((group, index) => {
    if (index === to) return { ...group, dials: movedDials };
    if (index === from) return { ...group, dials: group.dials.filter((dial) => dial.id !== source.dialId) };
    return group;
  });
}

function reordered<T>(items: T[], from: number, to: number): T[] {
  const result = items.slice();
  result.splice(from, 1);
  result.splice(to, 0, items[from]);
  return result;
}

export function searchDials(groups: Group[], query: string): Array<{ group: Group; dial: Dial }> {
  const needle = query.trim().toLocaleLowerCase();
  return groups.flatMap((group) => group.dials.filter((dial) => (
    [dial.title, dial.url, group.name].some((text) => text.toLocaleLowerCase().includes(needle))
  )).map((dial) => ({ group, dial })));
}
