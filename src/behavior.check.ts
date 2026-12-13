import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moveCollectionItem, searchDials, startupGroup } from './behavior.ts';
import { pruneTrash, restoreTrashEntry, trashCollectionItem } from './behaviorTrash.ts';
import { decodeSpeedDial, type SpeedDialData } from './speedDial.ts';

const dial = {
  id: 'one',
  title: 'Документы',
  url: 'https://example.com/',
  preview: 'data:image/png;base64,AAAA',
  previewLocked: true,
  intervalMinutes: 10,
  lastPreviewAt: 12,
};
const other = { id: 'two', title: 'Календарь', url: 'https://calendar.example.com/' };
const groups = [
  { id: 'first', name: 'Главная', dials: [dial, other], background: 'data:image/png;base64,AAAA' },
  { id: 'second', name: 'Работа', dials: [] },
];
const data: SpeedDialData = { version: 1, groups };

test('startup and local search resolve group IDs with a fallback', () => {
  assert.equal(startupGroup(groups, { startup: 'chosen', startupGroupId: 'second' }), groups[1]);
  assert.equal(startupGroup(groups, { startup: 'last', lastGroupId: 'first' }), groups[0]);
  assert.equal(startupGroup(groups, { startup: 'last', lastGroupId: 'missing' }), groups[0]);
  assert.deepEqual(searchDials(groups, ' ДОКУМЕНТЫ '), [{ group: groups[0], dial }]);
  assert.deepEqual(searchDials(groups, 'calendar'), [{ group: groups[0], dial: other }]);
});

test('cross-group move and trash round-trip preserve a dial and its position', () => {
  const reordered = moveCollectionItem(groups, { groupId: 'first', dialId: 'one' }, { groupId: 'first', dialId: 'two' });
  assert.deepEqual(reordered[0].dials, [other, dial]);
  const reorderedGroups = moveCollectionItem(groups, { groupId: 'second' }, { groupId: 'first' });
  assert.deepEqual(reorderedGroups, [groups[1], groups[0]]);
  const moved = moveCollectionItem(reordered, { groupId: 'first', dialId: 'one' }, { groupId: 'second' });
  assert.deepEqual(moved.map((group) => group.dials), [[other], [dial]]);
  const deleted = trashCollectionItem({ ...data, groups: moved }, { groupId: 'second', dialId: 'one' }, 100);
  const portable = decodeSpeedDial(JSON.parse(JSON.stringify(deleted)));
  const restored = restoreTrashEntry(portable, portable.trash![0].id, 101);
  assert.deepEqual(restored.groups, moved);
  assert.deepEqual(restored.trash, []);
});

test('whole group recovery keeps its contents and expiry starts at seven days', () => {
  const deletedAt = 100;
  const expiresAt = deletedAt + 7 * 24 * 60 * 60 * 1000;
  const deleted = trashCollectionItem(data, { groupId: 'first' }, deletedAt);
  const entry = deleted.trash![0];
  assert.equal(pruneTrash(deleted, expiresAt - 1), deleted);
  assert.deepEqual(restoreTrashEntry(deleted, entry.id, expiresAt - 1).groups, groups);
  assert.throws(() => restoreTrashEntry(deleted, entry.id, expiresAt), /expired/);
  assert.deepEqual(pruneTrash(deleted, expiresAt), { ...deleted, trash: [] });
  assert.throws(() => decodeSpeedDial({ ...deleted, trash: [{ ...entry, deletedAt: -1 }] }));
});

test('restoring trash after a backup merge keeps both live and deleted records', () => {
  const deleted = trashCollectionItem(data, { groupId: 'first' }, 100);
  const restored = restoreTrashEntry({ ...deleted, groups }, deleted.trash![0].id, 101);
  const [recovered, original] = decodeSpeedDial(restored).groups;
  assert.notEqual(recovered.id, original.id);
  assert.deepEqual({ ...recovered, id: original.id, dials: recovered.dials.map((item, index) => ({
    ...item, id: original.dials[index].id,
  })) }, original);
});
