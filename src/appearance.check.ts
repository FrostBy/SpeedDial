import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backgroundImageRect, DEFAULT_APPEARANCE, isAppearanceSettings, resolveBackdrop } from './appearance.ts';

test('appearance validation rejects invalid options and CSS values', () => {
  assert.equal(isAppearanceSettings(DEFAULT_APPEARANCE), true);
  assert.equal(isAppearanceSettings({ ...DEFAULT_APPEARANCE, tileOpacity: 101 }), false);
  assert.equal(isAppearanceSettings({ ...DEFAULT_APPEARANCE, backgroundFit: 'unknown' }), false);
  assert.equal(isAppearanceSettings({ ...DEFAULT_APPEARANCE, previewBacking: 'url(https://example.test/)' }), false);
});

test('group images override the global backdrop and v1 photos retain their default', () => {
  const global = 'data:image/png;base64,AAAA';
  const group = 'data:image/png;base64,BBBB';
  assert.equal(resolveBackdrop(DEFAULT_APPEARANCE, global).image, global);
  const gradient = { ...DEFAULT_APPEARANCE, backgroundMode: 'gradient' } as const;
  assert.deepEqual(resolveBackdrop(gradient, global), {
    image: undefined,
    color: gradient.backgroundColor,
    gradientEnd: gradient.backgroundColorEnd,
  });
  assert.deepEqual(resolveBackdrop(gradient, global, group), { image: group, color: undefined, gradientEnd: undefined });
});

test('contrast sampling matches the centered image fit for each backdrop size', () => {
  assert.deepEqual(backgroundImageRect('cover', 100, 100, 200, 100), [-50, 0, 200, 100]);
  assert.deepEqual(backgroundImageRect('contain', 100, 100, 200, 100), [0, 25, 100, 50]);
  assert.deepEqual(backgroundImageRect('stretch', 100, 100, 200, 100), [0, 0, 100, 100]);
  assert.deepEqual(backgroundImageRect('center', 100, 100, 200, 100), [-50, 0, 200, 100]);
});
