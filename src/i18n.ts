export type LanguagePreference = 'auto' | 'en' | 'ru';
type Language = Exclude<LanguagePreference, 'auto'>;

declare const chrome: { i18n?: { getUILanguage(): string } } | undefined;

function browserLanguage(): Language {
  const locale = typeof chrome === 'undefined' ? undefined : chrome?.i18n?.getUILanguage();
  return /^ru(?:[-_]|$)/i.test(locale ?? '') ? 'ru' : 'en';
}

let activeLanguage = browserLanguage();

export function setLanguage(preference: LanguagePreference = 'auto'): void {
  activeLanguage = preference === 'auto' ? browserLanguage() : preference;
  if (typeof document !== 'undefined' && document.documentElement.lang !== activeLanguage) {
    document.documentElement.lang = activeLanguage;
  }
}

export function language(): Language {
  return activeLanguage;
}

export function t(en: string, ru: string): string {
  return language() === 'ru' ? ru : en;
}
