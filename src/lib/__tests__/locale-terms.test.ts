// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import en from '../i18n/en.json';
import de from '../i18n/de.json';
import es from '../i18n/es.json';
import zh from '../i18n/zh.json';
import zhTW from '../i18n/zh-TW.json';

const LOCALES: Record<string, unknown> = { en, de, es, zh, 'zh-TW': zhTW };

function value(locale: unknown, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>((n, part) => (n as Record<string, unknown> | undefined)?.[part], locale);
}

describe('locale terms', () => {
  it('has the AI data notice in every language (the same text as the CSMS and portal)', () => {
    for (const [lang, locale] of Object.entries(LOCALES)) {
      for (const key of ['ai.dataNotice.title', 'ai.dataNotice.body']) {
        const text = value(locale, key);
        expect([lang, key, typeof text === 'string' && text.trim() !== '']).toEqual([
          lang,
          key,
          true,
        ]);
      }
    }
    expect(value(zh, 'ai.dataNotice.body')).toContain('驾驶员');
    expect(value(zhTW, 'ai.dataNotice.body')).toContain('駕駛員');
  });
});

describe('every text', () => {
  const flat = (node: unknown, prefix = ''): [string, string][] =>
    typeof node === 'string'
      ? [[prefix, node]]
      : Object.entries(node as object).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k));
  const values = (text: string): string => (text.match(/\{\{\w+\}\}/g) ?? []).sort().join();

  it.each(Object.keys(LOCALES))('is there in %s, with the values it names', (lang) => {
    const own = new Map(flat(LOCALES[lang]));
    const wrong = flat(en).filter(
      ([key, text]) => !own.get(key) || values(own.get(key) ?? '') !== values(text),
    );
    expect(wrong.map(([key]) => key)).toEqual([]);
    expect(own.size).toBe(flat(en).length);
  });
});

// A card is an RFID card or a credit card, a code a QR code, a verification
// code or a recovery code: neither word stands alone (owner rule on exact words).
describe('exact words', () => {
  const texts = (node: unknown, prefix = ''): [string, string][] =>
    typeof node === 'string'
      ? [[prefix, node]]
      : Object.entries(node as object).flatMap(([k, v]) => texts(v, prefix ? `${prefix}.${k}` : k));
  // The AI data notices are the texts of the CSMS, word for word.
  const ours = (locale: unknown): [string, string][] =>
    texts(locale)
      .filter(([key]) => !key.startsWith('ai.') && !key.startsWith('support.ai.'))
      // The name of a value is not read by the driver.
      .map(([key, text]) => [key, text.replace(/\{\{\w+\}\}/g, '')]);

  const BARE: Record<string, RegExp> = {
    en: /(?<!RFID |[Cc]redit )\bcards?\b/,
    de: /(?<!RFID-)\bKarten?\b|\bKartennummer/,
    es: /\btarjetas?\b(?! RFID| de crédito)/,
    zh: /(?<!RFID )(?<!信用)(?<!皮)卡(?!车)/,
    'zh-TW': /(?<!RFID )(?<!信用)(?<!皮)卡(?!車)/,
  };

  it.each(Object.keys(BARE))('names every card in full in %s', (lang) => {
    const bare = ours(LOCALES[lang]).filter(([, text]) => BARE[lang]?.test(text));
    expect(bare).toEqual([]);
  });

  it('names every QR code in full where the driver scans one', () => {
    const bare = ours(en).filter(
      ([key, text]) =>
        key.startsWith('charge.') && /\b(?<!QR )codes?\b/i.test(text) && !/country/.test(text),
    );
    expect(bare).toEqual([]);
  });
});
