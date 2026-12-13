import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_APPEARANCE } from './appearance.ts';
import {
  backupCheckDeadline, backupProblemMessage, decodeBackup, expiredSnapshotNames, legacyBackupProblem, parseBackup, recoverBackupSelection, recoverGroups,
  snapshotFileName, snapshotFileTime,
} from './backupFormat.ts';
import { setLanguage } from './i18n.ts';
import { DEFAULT_LAYOUT } from './layout.ts';
import { DEFAULT_PREVIEW_CAPTURE } from './previewSettings.ts';
import type { SpeedDialData } from './speedDial.ts';

test('a backup preserves embedded images, appearance, groups and schedules', () => {
  const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const data: SpeedDialData = {
    version: 1,
    background: image,
    autoPreviewBlocked: true,
    labels: { visible: false, size: 15, color: '#ffffff', bold: true },
    urlLabels: { visible: true, size: 12, color: 'auto', bold: false },
    backup: { intervalMinutes: 45, keep: 3 },
    groups: [{
      id: 'group',
      name: 'Работа',
      dials: [{
        id: 'link',
        title: 'Документы',
        url: 'https://example.com/',
        preview: image,
        previewLocked: true,
        intervalMinutes: 60,
        lastPreviewAt: 123,
      }],
    }, { id: 'speed-dial-main', name: 'Главная', dials: [] }],
  };
  assert.deepEqual(parseBackup(JSON.stringify(decodeBackup(data))), data);
});

test('missing and invalid data cannot be restored as an empty snapshot', () => {
  assert.throws(() => decodeBackup(undefined), { code: 'missingData' });
  assert.throws(() => parseBackup('{'), { code: 'invalidJson' });
  assert.throws(() => parseBackup('null'), { code: 'invalidData' });
  assert.throws(() => parseBackup('{"version":1,"groups":[],"backup":{"intervalMinutes":0,"keep":1}}'), { code: 'invalidData' });
  assert.throws(() => parseBackup('{"version":1,"groups":[],"background":"https://example.com/a.png"}'), { code: 'invalidData' });
  assert.deepEqual(parseBackup('{"version":1,"groups":[]}'), { version: 1, groups: [] });
});

test('stored backup problems display in the active language, including legacy errors', () => {
  const permission = legacyBackupProblem('Разрешите SpeedDial запись в папку резервных копий.');
  const rotation = legacyBackupProblem('Не удалось удалить старые снимки. Ошибка браузера (SecurityError).');
  assert.deepEqual(permission, { code: 'permission' });
  assert.deepEqual(rotation, { code: 'operation', browserError: 'SecurityError', duringRotation: true });

  try {
    setLanguage('en');
    assert.equal(backupProblemMessage(permission), 'Allow SpeedDial to write to the backup folder.');
    assert.equal(backupProblemMessage(rotation), 'Could not remove old snapshots. Browser error (SecurityError).');
    assert.throws(() => parseBackup('{'), /invalid JSON/);

    setLanguage('ru');
    assert.equal(backupProblemMessage(permission), 'Разрешите SpeedDial запись в папку резервных копий.');
    assert.equal(backupProblemMessage(rotation), 'Не удалось удалить старые снимки. Ошибка браузера (SecurityError).');
    assert.throws(() => parseBackup('{'), /некорректный JSON/);
  } finally {
    setLanguage();
  }
});

test('rotation keeps the verified snapshot even if the system clock moved back', () => {
  const owner = 'b99ad9b0-846e-4e8d-a3fb-1a2ca507b15d';
  const otherOwner = '31b8983e-9056-4494-80fb-b573b55fc3e6';
  const id = 'aabdbf83-a440-4300-93ea-f7dbfcfb359f';
  const current = snapshotFileName(new Date('2026-01-01'), owner, id);
  const stale = snapshotFileName(new Date('2026-01-02'), owner, id);
  const previous = snapshotFileName(new Date('2026-01-03'), owner, id);
  const unrelated = snapshotFileName(new Date('2026-01-01'), otherOwner, id);
  const files = [previous, 'speeddial-backup.json', unrelated, stale, current];

  assert.equal(snapshotFileTime(current, owner), Date.parse('2026-01-01'));
  assert.equal(snapshotFileTime(unrelated, owner), undefined);
  assert.deepEqual(expiredSnapshotNames(files, owner, current, 2), [stale]);
  assert.deepEqual(expiredSnapshotNames(files, owner, current, 1), [previous, stale]);
  assert.deepEqual(expiredSnapshotNames(files, owner, current, 3), []);
});

test('a scheduled check becomes overdue after two configured intervals', () => {
  const checkedAt = Date.parse('2026-01-01T10:00:00Z');
  assert.equal(backupCheckDeadline(checkedAt, 15), Date.parse('2026-01-01T10:30:00Z'));
});

test('selective recovery refreshes the selected group and preserves moved dials in other groups', () => {
  const moved = { id: 'moved', title: 'Документы', url: 'https://example.com/' };
  const retained = { id: 'retained', name: 'Личное', dials: [moved] };
  const data: SpeedDialData = {
    version: 1, autoPreviewBlocked: true,
    groups: [{ id: 'work', name: 'Работа', dials: [] }, retained],
  };
  const restored = recoverGroups(data, [{ id: 'work', name: 'Архив работы', dials: [moved] }], 'restore');

  assert.equal(restored.autoPreviewBlocked, true);
  assert.equal(restored.groups[1], retained);
  assert.equal(restored.groups[0].name, 'Архив работы');
  assert.notEqual(restored.groups[0].dials[0].id, moved.id);
  assert.equal(restored.groups[0].dials[0].url, moved.url);
  assert.deepEqual(decodeBackup(restored), restored);
});

test('merge skips duplicate URLs within the matching group while preserving other groups', () => {
  const preview = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const dial = { id: 'live', title: 'Живая ссылка', url: 'https://example.com/', preview, previewLocked: true };
  const other = { id: 'other', name: 'Другая группа', dials: [{ ...dial, id: 'other-dial' }] };
  const data: SpeedDialData = {
    version: 1,
    groups: [{ id: 'live-group', name: 'Работа', dials: [dial] }, other],
  };
  const duplicate = { id: 'incoming', title: 'Из копии', url: 'https://example.com' };
  const incoming = { id: 'imported-group', name: 'Работа', dials: [duplicate] };
  assert.equal(recoverGroups(data, [incoming], 'merge'), data);

  const extra = { id: 'extra', title: 'Новый сайт', url: 'https://example.org/' };
  const merged = recoverGroups(data, [
    { ...incoming, dials: [duplicate, extra] },
    { id: other.id, name: 'Архив', dials: [duplicate] },
  ], 'merge');

  assert.deepEqual(merged.groups[0].dials, [dial, extra]);
  assert.equal(merged.groups[1], other);
  assert.notEqual(merged.groups[2].id, other.id);
  assert.deepEqual(merged.groups[2].dials, [duplicate]);
  assert.deepEqual(decodeBackup(merged), merged);
});

test('settings-only recovery accepts a copy with no groups and resets fields absent from a legacy copy', () => {
  const image = 'data:image/png;base64,AAAA';
  const group = { id: 'group', name: 'Работа', dials: [], background: image };
  const live: SpeedDialData = {
    version: 1,
    groups: [group],
    trash: [{ id: 'deleted', kind: 'group', group, index: 0, deletedAt: 123 }],
  };
  const snapshot: SpeedDialData = {
    version: 1,
    groups: [],
    background: image,
    autoPreviewBlocked: true,
    backup: { intervalMinutes: 21, keep: 3 },
    labels: { visible: true, size: 15, color: 'auto' },
    urlLabels: { visible: false, size: 12, color: '#ffffff' },
    layout: DEFAULT_LAYOUT,
    appearance: { ...DEFAULT_APPEARANCE, theme: 'light' },
    behavior: { linkOpening: 'background', language: 'ru' },
    previewSettings: DEFAULT_PREVIEW_CAPTURE,
    trash: [],
  };
  const restored = recoverBackupSelection(live, snapshot, [], 'restore', true);
  assert.deepEqual(decodeBackup(restored), { ...snapshot, groups: live.groups, trash: live.trash });
  assert.equal(restored.groups, live.groups);
  assert.equal(restored.trash, live.trash);

  const legacy: SpeedDialData = { version: 1, groups: [] };
  assert.deepEqual(recoverBackupSelection(restored, legacy, [], 'restore', true), live);
  const withoutTrash = recoverBackupSelection({ version: 1, groups: live.groups }, snapshot, [], 'restore', true);
  assert.equal(Object.hasOwn(withoutTrash, 'trash'), false);
});

test('selected group replacement and merge apply backup preferences only when requested', () => {
  const liveDial = { id: 'live-dial', title: 'Рабочий документ', url: 'https://example.test/doc' };
  const liveGroup = { id: 'work', name: 'Работа', dials: [liveDial] };
  const retainedGroup = { id: 'other', name: 'Личное', dials: [], background: 'data:image/png;base64,AAAA' };
  const incomingDial = { ...liveDial, id: 'copy-dial', title: 'Архив', preview: 'data:image/png;base64,BBBB' };
  const incomingGroup = { ...liveGroup, dials: [incomingDial], background: 'data:image/png;base64,CCCC' };
  const live: SpeedDialData = { version: 1, groups: [liveGroup, retainedGroup], behavior: { linkOpening: 'new' } };
  const snapshot: SpeedDialData = {
    version: 1, groups: [incomingGroup], behavior: { linkOpening: 'background' }, backup: { intervalMinutes: 17, keep: 4 },
  };

  const groupsOnly = recoverBackupSelection(live, snapshot, snapshot.groups, 'restore', false);
  assert.deepEqual(groupsOnly, { ...live, groups: [incomingGroup, retainedGroup] });
  const combined = recoverBackupSelection(live, snapshot, snapshot.groups, 'restore', true);
  assert.deepEqual(decodeBackup(combined), { ...snapshot, groups: [incomingGroup, retainedGroup] });
  assert.equal(combined.groups[1], retainedGroup);

  const merged = recoverBackupSelection(live, snapshot, snapshot.groups, 'merge', true);
  assert.deepEqual(merged, { ...snapshot, groups: live.groups });
  assert.equal(merged.groups[0].dials[0], liveDial);
});
