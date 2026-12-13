import { withDefaultGroup, type Dial, type Group, type SpeedDialData } from './speedDial.ts';
import type { CollectionTarget } from './behavior.ts';

const TRASH_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export type TrashEntry = { id: string; index: number; deletedAt: number } & (
  { kind: 'dial'; groupId: string; dial: Dial } | { kind: 'group'; group: Group }
);

export function trashEntries(data: SpeedDialData, now = Date.now()): TrashEntry[] {
  return (data.trash ?? []).filter(({ deletedAt }) => now - deletedAt < TRASH_RETENTION_MS);
}

export function pruneTrash(data: SpeedDialData, now = Date.now()): SpeedDialData {
  const trash = trashEntries(data, now);
  return trash.length === (data.trash?.length ?? 0) ? data : { ...data, trash };
}

export function trashCollectionItem(data: SpeedDialData, target: CollectionTarget, now = Date.now()): SpeedDialData {
  const groups = withDefaultGroup(data.groups);
  const groupIndex = groups.findIndex((group) => group.id === target.groupId);
  if (groupIndex < 0) throw new Error('Group was removed');
  const group = groups[groupIndex];
  const trash = trashEntries(data, now);
  const entry = { id: crypto.randomUUID(), deletedAt: now };

  if (!target.dialId) {
    return {
      ...data,
      groups: withDefaultGroup(groups.filter((item) => item !== group), crypto.randomUUID()),
      trash: [{ ...entry, kind: 'group', group, index: groupIndex }, ...trash],
    };
  }

  const index = group.dials.findIndex((dial) => dial.id === target.dialId);
  if (index < 0) throw new Error('Link was removed');
  return {
    ...data,
    groups: groups.map((item) => item === group ? { ...group, dials: group.dials.filter((_, position) => position !== index) } : item),
    trash: [{ ...entry, kind: 'dial', groupId: group.id, dial: group.dials[index], index }, ...trash],
  };
}

export function restoreTrashEntry(data: SpeedDialData, id: string, now = Date.now()): SpeedDialData {
  const entries = trashEntries(data, now);
  const entry = entries.find((item) => item.id === id);
  if (!entry) throw new Error('Trash entry expired or was restored');
  const trash = entries.filter((item) => item !== entry);
  const dialIds = new Set(data.groups.flatMap((group) => group.dials.map((dial) => dial.id)));
  const rekeyDial = (dial: Dial) => dialIds.has(dial.id) ? { ...dial, id: crypto.randomUUID() } : dial;

  if (entry.kind === 'group') {
    const groups = data.groups.slice();
    const group = {
      ...entry.group,
      id: groups.some(({ id }) => id === entry.group.id) ? crypto.randomUUID() : entry.group.id,
      dials: entry.group.dials.map(rekeyDial),
    };
    groups.splice(entry.index, 0, group);
    return { ...data, groups, trash };
  }

  const groups = withDefaultGroup(data.groups);
  const target = groups.find(({ id }) => id === entry.groupId) ?? groups[0];
  const dials = target.dials.slice();
  dials.splice(target.id === entry.groupId ? entry.index : dials.length, 0, rekeyDial(entry.dial));
  return { ...data, groups: groups.map((group) => group === target ? { ...group, dials } : group), trash };
}
