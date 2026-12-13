import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dialGridMetrics, freeDialSlots, horizontalDialRows, layoutContentWidth } from './dialGrid.ts';
import { DEFAULT_LAYOUT } from './layout.ts';

test('placeholder tiles fill just the last row, including when there are no links', () => {
  assert.equal(freeDialSlots(0, 5), 5);
  assert.equal(freeDialSlots(2, 5), 3);
  assert.equal(freeDialSlots(5, 5), 0);
  assert.equal(freeDialSlots(6, 5), 4);
  assert.equal(freeDialSlots(10, 5), 0);
  assert.equal(freeDialSlots(5, 1), 0);
});

test('auto column count follows width, while fixed and manual retain the configured count', () => {
  assert.deepEqual(dialGridMetrics(680), { columns: 4, columnWidth: 158 });
  assert.deepEqual(dialGridMetrics(332), { columns: 2, columnWidth: 158 });
  assert.deepEqual(dialGridMetrics(240, { ...DEFAULT_LAYOUT, mode: 'fixed', columns: 4 }), { columns: 4, columnWidth: 48 });
  assert.deepEqual(dialGridMetrics(240, { ...DEFAULT_LAYOUT, mode: 'manual', columns: 4 }), { columns: 4, columnWidth: 158 });
});

test('the first explicit count accounts for the configured workspace width and side padding', () => {
  const layout = { ...DEFAULT_LAYOUT, widthUnit: '%' as const, width: 50, paddingSide: 20 };
  const width = layoutContentWidth(1600, layout);
  assert.equal(width, 760);
  assert.equal(dialGridMetrics(width, layout).columns, 4);
});

test('automatic side padding follows the horizontal gap and keeps manual zero', () => {
  const layout = { ...DEFAULT_LAYOUT, widthUnit: '%' as const, width: 50, columnGap: 24, rowGap: 60 };
  assert.equal(layoutContentWidth(1600, DEFAULT_LAYOUT), 1168);
  assert.equal(layoutContentWidth(1000, layout), 452);
  assert.equal(layoutContentWidth(1000, { ...layout, columnGap: 0 }), 500);
  assert.equal(layoutContentWidth(1000, { ...layout, paddingSide: 0 }), 500);
  assert.equal(layoutContentWidth(20, layout), 1);
});

test('horizontal scrolling fills only the part of the last column that fits', () => {
  const rows = horizontalDialRows(340, 100, 16);
  assert.equal(rows, 3);
  assert.equal(freeDialSlots(7, rows), 2);
  assert.equal(horizontalDialRows(40, 100, 16), 1);
});
