import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_LAYOUT, isLayoutSettings, MAX_COLUMNS } from './layout.ts';

test('layout validates mode-specific dimensions and rejects malformed settings', () => {
  assert.ok(isLayoutSettings(DEFAULT_LAYOUT));
  assert.ok(isLayoutSettings({ ...DEFAULT_LAYOUT, mode: 'manual', columns: 4 }));
  assert.ok(isLayoutSettings({ ...DEFAULT_LAYOUT, widthUnit: '%', width: 100, paddingSide: 0 }));
  assert.equal(isLayoutSettings({ ...DEFAULT_LAYOUT, mode: 'manual' }), false);
  assert.equal(isLayoutSettings({ ...DEFAULT_LAYOUT, mode: 'fixed', columns: MAX_COLUMNS + 1 }), false);
  assert.equal(isLayoutSettings({ ...DEFAULT_LAYOUT, widthUnit: '%', width: 101 }), false);
  assert.equal(isLayoutSettings({ ...DEFAULT_LAYOUT, tileWidth: Infinity }), false);
  assert.equal(isLayoutSettings({ ...DEFAULT_LAYOUT, ratio: 'custom', ratioHeight: 0 }), false);
  assert.equal(isLayoutSettings({ ...DEFAULT_LAYOUT, placeholders: 'false' }), false);
});
