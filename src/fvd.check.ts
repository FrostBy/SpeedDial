import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fvdImportProblem, parseFvdExport } from './fvd.ts';
import { setLanguage } from './i18n.ts';
import { decodeSpeedDial } from './speedDial.ts';

test('FVD import preserves order, converts IDs, and locks local previews', () => {
  const thumbnail = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const source = JSON.stringify({
    db: {
      groups: [
        { id: '2', name: 'Later', position: 2 },
        { id: 1, name: 'First', position: '1' },
        { id: 3, name: '', position: 3 },
      ],
      dials: [
        { id: 7, group_id: 1, url: 'https://other.example', auto_title: 'Other', position: 3, thumb_url: 'https://other.example/preview.png' },
        { id: 6, group_id: '1', url: 'https://example.com', title: ' Example ', position: '2', thumb: thumbnail },
        { id: 8, group_id: 1, url: 'https://example.net' },
        { id: 9, group_id: 1, url: 'javascript:alert(1)' },
        { id: 10, group_id: 1, url: 'https://name:password@example.com' },
        { id: 11, group_id: 1, url: 'https://svg.example', position: 4, thumb: 'data:image/svg+xml;base64,PHN2Zy8+' },
        { id: 12, group_id: 3, url: 'https://example.com' },
      ],
      deny: [],
    },
    prefs: {},
  });

  const { groups, ...counts } = parseFvdExport(`\uFEFF${source}`);
  assert.deepEqual(counts, { links: 4, previews: 1, skippedGroups: 1, skippedLinks: 3, skippedPreviews: 2 });
  assert.deepEqual(groups.map((group) => group.name), ['First', 'Later']);
  assert.deepEqual(groups[0].dials.map((dial) => dial.title), ['Example', 'Other', 'svg.example', 'example.net']);
  assert.equal(groups[0].dials[0].preview, thumbnail);
  assert.equal(groups[0].dials[0].previewLocked, true);
  assert.equal(groups[0].dials[1].preview, undefined);
  assert.match(groups[0].id, /^[0-9a-f-]{36}$/);
  assert.notEqual(groups[0].id, parseFvdExport(source).groups[0].id);
  assert.deepEqual(decodeSpeedDial({ version: 1, groups }).groups, groups);
});

test('FVD import rejects invalid JSON and unrelated backup data', () => {
  assert.throws(() => parseFvdExport('{'), /JSON/);
  assert.throws(() => parseFvdExport('{"version":1,"groups":[]}'), /db\.groups/);
});

test('FVD validation can display an existing error after a language change', () => {
  try {
    setLanguage('en');
    assert.throws(() => parseFvdExport('{'), (error: unknown) => {
      assert.equal(fvdImportProblem(error), 'Could not read the FVD export as JSON.');
      setLanguage('ru');
      assert.equal(fvdImportProblem(error), 'В экспорте FVD не удалось прочитать JSON.');
      return true;
    });
  } finally {
    setLanguage();
  }
});
