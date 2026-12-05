// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

/* eslint-disable import/no-named-as-default-member -- i18n.use/changeLanguage are the documented instance methods on the default export. */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ENABLED_LANGUAGES,
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
  type LanguageCode,
} from '@/lib/config';

// Native-script display names, shown in the language picker.
export const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  en: 'English',
  es: 'Español',
  zh: '简体中文',
  de: 'Deutsch',
  'zh-TW': '繁體中文',
};

// Lazy loaders: only the active language's catalogue is parsed at startup; the
// rest are required on demand when the user (or server preference) switches.
// Static require strings keep each catalogue bundle-analyzable.
const LOADERS: Record<LanguageCode, () => Record<string, unknown>> = {
  en: () => require('./en.json') as Record<string, unknown>,
  es: () => require('./es.json') as Record<string, unknown>,
  zh: () => require('./zh.json') as Record<string, unknown>,
  de: () => require('./de.json') as Record<string, unknown>,
  'zh-TW': () => require('./zh-TW.json') as Record<string, unknown>,
};

const STORAGE_KEY = 'app.language';
// The driver's account language from the last profile load (not a local choice).
const ACCOUNT_LANGUAGE_KEY = 'app.accountLanguage';
const loadedCatalogues = new Set<LanguageCode>();

function isSupported(code: string): code is LanguageCode {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(code);
}

// Register a language's catalogue with i18next once, on first use.
function ensureCatalogue(code: LanguageCode): void {
  if (loadedCatalogues.has(code)) return;
  i18n.addResourceBundle(code, 'translation', LOADERS[code](), true, true);
  loadedCatalogues.add(code);
}

void i18n.use(initReactI18next).init({
  // Start with only the default language; 'en' is also loaded below as the
  // fallback so missing keys never render blank.
  resources: { [DEFAULT_LANGUAGE]: { translation: LOADERS[DEFAULT_LANGUAGE]() } },
  lng: DEFAULT_LANGUAGE,
  fallbackLng: 'en',
  supportedLngs: [...SUPPORTED_LANGUAGES],
  interpolation: { escapeValue: false },
  returnNull: false,
});
loadedCatalogues.add(DEFAULT_LANGUAGE);
ensureCatalogue('en');

function isEnabled(code: string): code is LanguageCode {
  return (ENABLED_LANGUAGES as string[]).includes(code);
}

// Options for the language picker, in brand-configured display order.
export function enabledLanguageOptions(): { code: LanguageCode; label: string }[] {
  return ENABLED_LANGUAGES.map((code) => ({ code, label: LANGUAGE_LABELS[code] }));
}

// User's explicit choice: switch live and remember it across launches.
export async function setAppLanguage(code: string): Promise<void> {
  if (!isEnabled(code)) return;
  ensureCatalogue(code);
  await i18n.changeLanguage(code);
  try {
    await AsyncStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* best-effort persistence */
  }
}

// The device language, read with no native module (Hermes Intl follows the
// device locale). Null when the runtime cannot tell.
export function deviceLocale(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return null;
  }
}

// The enabled language a BCP 47 locale names, or null ('fr-FR', or a language
// the brand has not enabled). Traditional Chinese locales map to zh-TW.
export function enabledLanguageOf(locale: string | null | undefined): LanguageCode | null {
  const lower = (locale ?? '').trim().toLowerCase();
  if (lower === '') return null;
  let code: string;
  if (lower.startsWith('zh')) {
    code = /^zh-(tw|hk|mo|hant)\b/.test(lower) ? 'zh-TW' : 'zh';
  } else {
    // split always returns at least one part; the default is unreachable.
    /* istanbul ignore next */
    code = lower.split('-')[0] ?? '';
  }
  return isEnabled(code) ? code : null;
}

async function readStored(key: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

// Run once on launch, before any server reply, so a screen or alert shown while
// the API cannot be reached is in the driver's language: the explicit choice,
// else the driver's account language from the last profile load, else the
// device language, else the brand default already set at init.
export async function bootstrapLanguage(): Promise<void> {
  const choice = await readStored(STORAGE_KEY);
  const account = await readStored(ACCOUNT_LANGUAGE_KEY);
  const target =
    (choice != null && isSupported(choice) ? choice : null) ??
    (account != null && isSupported(account) ? account : null) ??
    enabledLanguageOf(deviceLocale());
  if (target != null && i18n.language !== target) {
    ensureCatalogue(target);
    await i18n.changeLanguage(target);
  }
}

// The app language now, sent with a registration so the new account starts in
// it (the server uses the company default only when none is sent).
export function currentAppLanguage(): LanguageCode {
  return isSupported(i18n.language) ? i18n.language : DEFAULT_LANGUAGE;
}

// Adopt the server-side driver preference, but only when the user has not made
// an explicit local choice (a stored value always wins).
export async function applyDriverLanguage(code: string | null | undefined): Promise<void> {
  if (code == null || !isSupported(code)) return;
  // Remember it for the next launch, which may start with the server down.
  try {
    await AsyncStorage.setItem(ACCOUNT_LANGUAGE_KEY, code);
  } catch {
    /* best-effort persistence */
  }
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    if (stored != null) return;
  } catch {
    /* if storage is unreadable, still apply the server preference */
  }
  if (i18n.language !== code) {
    ensureCatalogue(code);
    await i18n.changeLanguage(code);
  }
}

export default i18n;
