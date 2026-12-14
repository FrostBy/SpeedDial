import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUTOMATIC_CAPTURE_WINDOW_OPTIONS, batchPreviewTargets, canRefreshPreview, isExactPreviewPage, isPreviewPage,
  setBatchPreviewLock, shouldFocusPreview,
} from './previewPolicy.ts';
import { DEFAULT_PREVIEW_CAPTURE, isPreviewSettings } from './previewSettings.ts';
import { decodeSpeedDial, type Dial, type SpeedDialData } from './speedDial.ts';

const data: SpeedDialData = { version: 1, groups: [] };
const dial: Dial = { id: 'dial', title: 'Example', url: 'https://example.com/' };

test('automatic captures request a normal minimized window without focus', () => {
  assert.deepEqual(AUTOMATIC_CAPTURE_WINDOW_OPTIONS, { type: 'normal', state: 'minimized', focused: false });
});

test('only explicit dial and batch refreshes request foreground focus', () => {
  assert.equal(shouldFocusPreview('manual'), true);
  assert.equal(shouldFocusPreview('batch'), true);
  assert.equal(shouldFocusPreview('new'), false);
  assert.equal(shouldFocusPreview('scheduled'), false);
  assert.equal(shouldFocusPreview('visit'), false);
});

test('a visit retry requires a pending failure, respects automatic locks and uses the exact URL', () => {
  const pending = { ...dial, previewRetryPending: true };
  assert.equal(canRefreshPreview(data, dial, 'visit'), false);
  assert.equal(canRefreshPreview(data, pending, 'visit'), true);
  assert.equal(canRefreshPreview({ ...data, autoPreviewBlocked: true }, pending, 'visit'), false);
  assert.equal(canRefreshPreview(data, { ...pending, previewLocked: true }, 'visit'), false);
  assert.equal(canRefreshPreview(data, pending, 'scheduled'), false);

  const target = new URL('https://example.com/start?view=1');
  assert.equal(isExactPreviewPage(target, 'https://EXAMPLE.com:443/start?view=1'), true);
  assert.equal(isExactPreviewPage(target, 'https://example.com/start?view=2'), false);
  assert.equal(isExactPreviewPage(target, 'https://example.com/start?view=1#other'), false);
  assert.equal(isExactPreviewPage(target, 'https://example.com/another'), false);
});

test('only automatic previews respect global and per-dial locks', () => {
  const blocked = { ...data, autoPreviewBlocked: true };
  const locked = { ...dial, previewLocked: true, intervalMinutes: 1 };

  assert.equal(canRefreshPreview(data, dial, 'new'), true);
  assert.equal(canRefreshPreview(blocked, dial, 'new'), false);
  assert.equal(canRefreshPreview(data, locked, 'new'), false);
  assert.equal(canRefreshPreview(data, locked, 'scheduled'), false);
  assert.equal(canRefreshPreview(data, locked, 'batch'), false);
  assert.equal(canRefreshPreview(blocked, dial, 'batch'), false);
  assert.equal(canRefreshPreview(data, dial, 'batch'), true);
  assert.equal(canRefreshPreview(blocked, locked, 'manual'), true);
});

test('scheduled refresh requires a configured interval and a due dial', () => {
  const scheduled = { ...dial, intervalMinutes: 2, lastPreviewAt: 60_000 };

  assert.equal(canRefreshPreview(data, dial, 'scheduled', 180_000), false);
  assert.equal(canRefreshPreview(data, scheduled, 'scheduled', 179_999), false);
  assert.equal(canRefreshPreview(data, scheduled, 'scheduled', 180_000), true);
  assert.equal(canRefreshPreview(data, { ...dial, intervalMinutes: 2 }, 'scheduled', 180_000), true);
});

test('a failed attempt waits for the configured interval', () => {
  const scheduled = { ...dial, intervalMinutes: 2, lastPreviewAt: 60_000, lastPreviewAttemptAt: 180_000 };

  assert.equal(canRefreshPreview(data, scheduled, 'scheduled', 299_999), false);
  assert.equal(canRefreshPreview(data, scheduled, 'scheduled', 300_000), true);
  assert.equal(canRefreshPreview(data, scheduled, 'manual', 180_000), true);
});

test('batch preview refresh selects just the requested group and skips locked links', () => {
  const collection: SpeedDialData = {
    ...data,
    groups: [
      { id: 'outside', name: 'Outside', dials: [{ ...dial, id: 'outside-dial' }] },
      { id: 'target', name: 'Target', dials: [dial, { ...dial, id: 'pinned', previewLocked: true }] },
    ],
  };
  assert.deepEqual(batchPreviewTargets(collection, 'target'), { jobs: [{ id: dial.id, groupId: 'target' }], locked: 1 });
  assert.deepEqual(batchPreviewTargets(collection, 'missing'), { jobs: [], locked: 0 });
  assert.equal(batchPreviewTargets(collection).jobs.length, 2);
  assert.deepEqual(batchPreviewTargets({ ...collection, autoPreviewBlocked: true }, 'target'), { jobs: [], locked: 1 });
});

test('batch locking changes only the requested group and preserves its previews', () => {
  const previewed = { ...dial, preview: 'data:image/png;base64,AAAA' };
  const otherDial = { ...dial, id: 'another-dial' };
  const collection: SpeedDialData = {
    ...data,
    groups: [
      { id: 'first', name: 'First', dials: [previewed] },
      { id: 'second', name: 'Second', dials: [otherDial] },
    ],
  };
  const locked = setBatchPreviewLock(collection, 'first', true);
  assert.deepEqual(locked.groups[0].dials, [{ ...previewed, previewLocked: true }]);
  assert.equal(locked.groups[1], collection.groups[1]);
  assert.equal(setBatchPreviewLock(locked, 'first', true), locked);
  assert.deepEqual(setBatchPreviewLock(locked, undefined, false).groups[0].dials, [{ ...previewed, previewLocked: false }]);
});

test('preview settings accept legacy defaults and reject malformed stored options', () => {
  assert.equal(isPreviewSettings({}), true);
  assert.deepEqual(decodeSpeedDial(data), data);
  assert.deepEqual(decodeSpeedDial({ ...data, previewSettings: DEFAULT_PREVIEW_CAPTURE }).previewSettings, DEFAULT_PREVIEW_CAPTURE);
  assert.equal(isPreviewSettings({ ...DEFAULT_PREVIEW_CAPTURE, newDialPreviewLocked: true, newDialIntervalMinutes: 1 }), true);
  assert.equal(isPreviewSettings({ quality: 0, delayMs: 0 }), true);
  for (const invalid of [[], { quality: 101 }, { width: 0 }, { height: '320' }, { delayMs: -1 }, { newDialPreviewLocked: 0 }]) {
    assert.equal(isPreviewSettings(invalid), false);
    assert.throws(() => decodeSpeedDial({ ...data, previewSettings: invalid }));
  }
});

test('the preview stays on the requested origin or its default HTTPS upgrade', () => {
  const target = new URL('http://example.com/');

  assert.equal(isPreviewPage(target, 'http://example.com/start'), true);
  assert.equal(isPreviewPage(target, 'https://example.com/start'), true);
  assert.equal(isPreviewPage(target, 'https://example.com:8443/start'), false);
  assert.equal(isPreviewPage(target, 'https://example.com.other.test/'), false);
  assert.equal(isPreviewPage(target, 'https://user@example.com/'), false);
  assert.equal(isPreviewPage(target, 'chrome-error://chromewebdata/'), false);
  assert.equal(isPreviewPage(new URL('https://example.com/'), target.href), false);
});
