import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getContrastingColor, getLabelAppearance, type LabelPhoto } from './labels.ts';

function box(left: number, top: number, width: number, height: number) {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

function photo(columns: number[], secondRow = columns): LabelPhoto {
  const pixels = [...columns, ...secondRow].flatMap((brightness) => [brightness, brightness, brightness, 255]);
  return { width: columns.length, height: 2, pixels: { width: columns.length, height: 2, data: Uint8ClampedArray.from(pixels) } };
}

test('label colors follow the photo below each title and backing appears for mixed contrast', () => {
  const frame = box(10, 20, 200, 200);
  assert.deepEqual(getLabelAppearance(photo([255, 255]), frame, frame), { color: '#000000', backing: false });
  assert.deepEqual(getLabelAppearance(photo([0, 0]), frame, frame), { color: '#ffffff', backing: false });

  const mixed = photo([255, 0]);
  assert.deepEqual(getLabelAppearance(mixed, frame, box(20, 40, 60, 20)), { color: '#000000', backing: false });
  assert.deepEqual(getLabelAppearance(mixed, frame, box(130, 40, 60, 20)), { color: '#ffffff', backing: false });
  assert.equal(getLabelAppearance(mixed, frame, box(80, 40, 60, 20)).backing, true);
});

test('label sampling accounts for the centered cover crop', () => {
  const frame = box(0, 0, 200, 200);
  const cropped = photo([255, 0, 0, 255]);
  assert.deepEqual(getLabelAppearance(cropped, frame, frame), { color: '#ffffff', backing: false });
});

test('stacked title and address lines can select different colors over the same photo', () => {
  const frame = box(0, 0, 200, 200);
  const layers = photo([255, 255], [0, 0]);
  assert.deepEqual(getLabelAppearance(layers, frame, box(45, 80, 110, 18)), { color: '#000000', backing: false });
  assert.deepEqual(getLabelAppearance(layers, frame, box(30, 101, 140, 14)), { color: '#ffffff', backing: false });
});

test('custom group backgrounds keep a readable foreground', () => {
  assert.equal(getContrastingColor('#f6f1f8'), '#000000');
  assert.equal(getContrastingColor('#282135'), '#ffffff');
});
