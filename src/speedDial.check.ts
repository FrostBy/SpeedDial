import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_APPEARANCE } from './appearance.ts';
import { setLanguage } from './i18n.ts';
import { DEFAULT_LAYOUT } from './layout.ts';
import { decodeSpeedDial, parseDialUrl, withDefaultGroup } from './speedDial.ts';

test('only HTTP and HTTPS links without credentials can be saved', () => {
  assert.equal(parseDialUrl(' https://example.com/a?q=b ')?.href, 'https://example.com/a?q=b');
  assert.equal(parseDialUrl('http://127.0.0.1:8000')?.href, 'http://127.0.0.1:8000/');

  for (const value of ['javascript:alert(1)', 'data:text/html,test', 'https://user:pass@example.com', 'example.com', '']) {
    assert.equal(parseDialUrl(value), undefined);
  }
});

test('storage distinguishes first use from invalid data', () => {
  const data = {
    version: 1,
    groups: [{ id: 'group', name: 'Работа', dials: [{ id: 'link', title: 'Документы', url: 'https://example.com/' }] }],
  };

  assert.deepEqual(decodeSpeedDial(undefined), { version: 1, groups: [] });
  assert.deepEqual(decodeSpeedDial(data), data);
  assert.throws(() => decodeSpeedDial({ version: 2, groups: [] }), /Invalid SpeedDial data/);
  assert.throws(() => decodeSpeedDial({ version: 1, groups: [{ id: 'group', name: 'Работа', dials: null }] }), /Invalid SpeedDial data/);
});

test('a default group needs no dials and preserves existing groups', () => {
  const first = withDefaultGroup([]);
  const existing = [{ id: 'existing', name: 'Работа', dials: [] }];

  assert.deepEqual(first, [{ id: 'speed-dial-main', name: 'Home', dials: [] }]);
  assert.equal(withDefaultGroup(existing), existing);
  assert.deepEqual(withDefaultGroup([], 'replacement'), [{ ...first[0], id: 'replacement' }]);

  setLanguage('ru');
  try {
    assert.equal(withDefaultGroup([])[0].name, 'Главная');
    assert.equal(withDefaultGroup(first), first);
  } finally {
    setLanguage();
  }
});

test('storage preserves settings and rejects unsafe images and colliding dial IDs', () => {
  const dial = { id: 'a', title: 'Link', url: 'https://example.com/', preview: 'data:image/webp;base64,AAAA' };
  const group = { id: 'one', name: 'Group', dials: [dial] };
  const data = {
    version: 1,
    groups: [group],
    background: 'data:image/png;base64,AAAA',
    autoPreviewBlocked: true,
    backup: { intervalMinutes: 5, keep: 3 },
    labels: { visible: true, size: 20, color: '#AABBCC', bold: true },
    urlLabels: { visible: false, size: 12, color: 'auto', bold: false },
  };

  assert.deepEqual(decodeSpeedDial(data), data);
  assert.throws(() => decodeSpeedDial({ ...data, background: 'data:image/svg+xml;base64,AAAA' }));
  assert.throws(() => decodeSpeedDial({ ...data, labels: { ...data.labels, color: 'var(--text)' } }));
  assert.throws(() => decodeSpeedDial({ ...data, urlLabels: { ...data.urlLabels, size: 9 } }));
  assert.throws(() => decodeSpeedDial({ ...data, urlLabels: { ...data.urlLabels, bold: 'yes' } }));
  assert.throws(() => decodeSpeedDial({ ...data, groups: [group, { ...group, id: 'two' }] }), /Duplicate SpeedDial ID/);
});

test('portable settings survive validation and malformed additions are rejected', () => {
  const data = {
    version: 1,
    groups: [{ id: 'group', name: 'Работа', dials: [], background: 'data:image/png;base64,AAAA' }],
    layout: DEFAULT_LAYOUT,
    appearance: DEFAULT_APPEARANCE,
    behavior: { startup: 'chosen', startupGroupId: 'group', linkOpening: 'background', confirmDeletion: false, language: 'ru' },
    previewSettings: { delayMs: 2000, newDialPreviewLocked: true },
  };
  assert.deepEqual(decodeSpeedDial(data), data);
  assert.throws(() => decodeSpeedDial({ ...data, layout: { ...data.layout, mode: 'manual' } }));
  assert.throws(() => decodeSpeedDial({ ...data, appearance: { ...data.appearance, backgroundColor: 'red' } }));
  assert.throws(() => decodeSpeedDial({ ...data, behavior: { startup: 'chosen' } }));
  assert.throws(() => decodeSpeedDial({ ...data, behavior: { language: 'fr' } }));
  assert.throws(() => decodeSpeedDial({ ...data, previewSettings: { delayMs: -1 } }));
  assert.throws(() => decodeSpeedDial({ ...data, groups: [{ ...data.groups[0], background: 'https://example.com/' }] }));
});
