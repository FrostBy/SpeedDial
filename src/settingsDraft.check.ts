import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_APPEARANCE } from './appearance.ts';
import { patchSettings, resetSettings, settingsSection } from './settingsDraft.ts';
import { decodeSpeedDial, type SpeedDialData } from './speedDial.ts';

const image = 'data:image/png;base64,AAAA';
const original: SpeedDialData = {
  version: 1,
  appearance: { ...DEFAULT_APPEARANCE, theme: 'light', tileRadius: 28 },
  behavior: { lastGroupId: 'original' },
  groups: [{ id: 'group', name: 'Group', dials: [] }],
};

test('section reset preserves a live change to an unrelated setting', () => {
  const live = {
    ...original,
    behavior: { lastGroupId: 'live', linkOpening: 'new' as const },
  };
  const reset = patchSettings(live, original, resetSettings(original, 'behavior'), 'behavior');
  assert.equal(reset.appearance?.theme, 'dark');
  assert.equal(reset.appearance?.tileRadius, 28);
  assert.deepEqual(reset.behavior, live.behavior);
  assert.strictEqual(reset.groups, live.groups);
});

test('scoped patch edits only the changed nested fields', () => {
  const draft = { ...original, appearance: { ...original.appearance!, tileShadow: true } };
  const live = { ...original, appearance: { ...original.appearance!, tileRadius: 12, theme: 'system' as const } };
  const patched = patchSettings(live, original, draft, 'tiles');
  assert.deepEqual(patched.appearance, { ...live.appearance, tileShadow: true });
  assert.strictEqual(patchSettings(live, original, draft, 'groups'), live);
});

test('General applies and resets the language without overwriting live behavior', () => {
  const live = { ...original, behavior: { lastGroupId: 'live' } };
  const draft: SpeedDialData = { ...original, behavior: { ...original.behavior, language: 'ru' } };
  const applied = patchSettings(live, original, draft, 'behavior');
  assert.deepEqual(applied.behavior, { lastGroupId: 'live', language: 'ru' });

  const reset = patchSettings(applied, applied, resetSettings(applied, 'behavior'), 'behavior');
  assert.deepEqual(reset.behavior, { lastGroupId: 'live', language: 'auto' });
  assert.strictEqual(patchSettings(live, original, resetSettings(original, 'behavior'), 'layout'), live);
});

test('group image edits retain live group details and avoid recreating a removed group', () => {
  const draft = { ...original, groups: [{ ...original.groups[0], background: image }] };
  const liveGroup = { ...original.groups[0], name: 'Renamed', dials: [{ id: 'dial', title: 'Link', url: 'https://example.test' }] };
  const live = { ...original, groups: [liveGroup] };
  assert.deepEqual(patchSettings(live, original, draft, 'background').groups, [{ ...liveGroup, background: image }]);
  const removed = { ...live, groups: [] };
  assert.strictEqual(patchSettings(removed, original, draft, 'background'), removed);
  const empty = decodeSpeedDial(undefined);
  const withVirtualGroup = { ...empty, groups: [{ id: 'speed-dial-main', name: 'Home', dials: [], background: image }] };
  assert.deepEqual(patchSettings(empty, empty, withVirtualGroup, 'background'), withVirtualGroup);
});

test('legacy routes stay in their corresponding settings sections', () => {
  assert.equal(settingsSection('appearance'), 'tiles');
  assert.equal(settingsSection('import'), 'data');
  assert.equal(settingsSection('backup'), 'data');
});

test('scheduled backup draft preserves invalid numeric edits until final model validation', () => {
  const invalid = patchSettings(original, original, { ...original, backup: { intervalMinutes: NaN, keep: 3 } }, 'data');
  assert.equal(invalid.backup?.keep, 3);
  assert.throws(() => decodeSpeedDial(invalid), /Invalid SpeedDial data/);
  assert.strictEqual(patchSettings(original, original, { ...original, autoPreviewBlocked: false }, 'preview'), original);
});
