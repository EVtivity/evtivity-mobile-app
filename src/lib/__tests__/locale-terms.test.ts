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

// Forms of address and words the texts do not use (`frontend/i18n.md` in the CSMS repo).
describe('rejected words', () => {
  const texts = (node: unknown, prefix = ''): [string, string][] =>
    typeof node === 'string'
      ? [[prefix, node]]
      : Object.entries(node as object).flatMap(([k, v]) => texts(v, prefix ? `${prefix}.${k}` : k));

  const REJECTED: Record<string, RegExp> = {
    // du, never Sie (at the start of a sentence "Sie" is also "she" or "they").
    de: /Flottenverwalter|Gutschrift|(?<![.!?:] )(?<!\p{L})(?<!^)(?:Sie|Ihnen|Ihr(?:e[mnrs]?)?)(?!\p{L})/u,
    // usted, never tú.
    es: /(?<!\p{L})(?:tus?|tuy[oa]s?|tú|ti|te|contigo|puedes|quieres|tienes|estás|necesitas|inténtalo|déjalo)(?!\p{L})/iu,
  };
  it.each(Object.keys(REJECTED))('are not in %s', (lang) => {
    expect(texts(LOCALES[lang]).filter(([, text]) => REJECTED[lang]?.test(text))).toEqual([]);
  });

  it.each([
    ['zh', zh, '充电站'],
    ['zh-TW', zhTW, '充電站'],
  ])('say "site" in %s only where the English text means a site', (_lang, locale, site) => {
    const english = new Map(texts(en));
    const wrong = texts(locale).filter(
      ([key, text]) => text.includes(site) && !/\bsites?\b|location/i.test(english.get(key) ?? ''),
    );
    expect(wrong).toEqual([]);
  });
});
