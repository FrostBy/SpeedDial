import assert from 'node:assert/strict';
import { test } from 'node:test';
import { language, setLanguage, t } from './i18n.ts';

test('Auto uses Chrome UI language and falls back to English', () => {
  let locale = 'ru-RU';
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: { i18n: { getUILanguage: () => locale } },
  });
  try {
    setLanguage();
    assert.equal(language(), 'ru');
    assert.equal(t('Home', 'Главная'), 'Главная');

    setLanguage('en');
    assert.equal(t('Home', 'Главная'), 'Home');

    locale = 'fr';
    setLanguage('auto');
    assert.equal(language(), 'en');

    setLanguage('ru');
    assert.equal(t('Home', 'Главная'), 'Главная');
  } finally {
    Reflect.deleteProperty(globalThis, 'chrome');
    setLanguage();
  }
  assert.equal(language(), 'en');
});
