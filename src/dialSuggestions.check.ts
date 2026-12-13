import assert from 'node:assert/strict';
import test from 'node:test';
import { rankDialSuggestions } from './dialSuggestions.ts';

test('history options prioritize host prefixes, then visits, and keep distinct safe paths', () => {
  const { suggestions } = rankDialSuggestions([
    { url: 'https://other.example/google', title: 'Google tutorial', visitCount: 90 },
    { url: 'https://www.google.example/maps', title: 'Maps', visitCount: 2 },
    { url: 'https://google.example/docs', title: 'Docs', visitCount: 20 },
    { url: 'https://GOOGLE.example/docs', title: 'Duplicate', visitCount: 10 },
    { url: 'https://user@google.example/private', title: 'Private' },
    { url: 'file:///google.html', title: 'File' },
  ], 'google');

  assert.deepEqual(suggestions, [
    { url: 'https://google.example/docs', title: 'Docs' },
    { url: 'https://www.google.example/maps', title: 'Maps' },
    { url: 'https://other.example/google', title: 'Google tutorial' },
  ]);
});

test('history options cap the dropdown without losing the exact title and fall back to hostname', () => {
  const records = Array.from({ length: 28 }, (_, index) => ({
    url: `https://test.example/path-${index}`, visitCount: 30 - index,
  }));
  const { suggestions, exactTitle } = rankDialSuggestions(records, 'https://TEST.example/path-27');

  assert.equal(suggestions.length, 25);
  assert.equal(suggestions.at(-1)?.url, 'https://test.example/path-24');
  assert.equal(exactTitle, 'test.example');
  assert.equal(rankDialSuggestions([{ url: 'https://test.example', title: ' Saved name ' }], 'https://test.example/').exactTitle,
    'Saved name');
});
