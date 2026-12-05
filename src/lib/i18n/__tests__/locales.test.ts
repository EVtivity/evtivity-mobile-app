// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// TC-AI-DR-UI-07: the driver AI support keys exist and are filled in every
// language, and the Chinese texts use the driver terms.

import en from '../en.json';
import de from '../de.json';
import es from '../es.json';
import zh from '../zh.json';
import zhTW from '../zh-TW.json';

const LOCALES: Record<string, unknown> = { en, de, es, zh, 'zh-TW': zhTW };

function flatten(node: unknown, prefix = ''): [string, string][] {
  if (typeof node === 'string') return [[prefix, node]];
  if (node == null || typeof node !== 'object') return [];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) =>
    flatten(v, prefix === '' ? k : `${prefix}.${k}`),
  );
}

function value(locale: unknown, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>((n, part) => (n as Record<string, unknown> | undefined)?.[part], locale);
}

// Every key the driver AI support screens read.
const AI_KEYS = [
  'support.status.ai_assist',
  'support.ai.choiceTitle',
  'support.ai.choiceAi',
  'support.ai.choiceTeam',
  'support.ai.changeChoice',
  'support.ai.notice.v1.title',
  'support.ai.notice.v1.automated',
  'support.ai.notice.v1.provider',
  'support.ai.notice.v1.person',
  'support.ai.notice.v1.choice',
  'support.ai.notice.v1.privacy',
  'support.ai.notice.v1.readsTitle',
  'support.ai.notice.v1.reads.case',
  'support.ai.notice.v1.reads.sessions',
  'support.ai.notice.v1.reads.tokens',
  'support.ai.notice.v1.reads.payments',
  'support.ai.notice.v1.reads.stations',
  'support.ai.notice.v1.reads.reservations',
  'support.ai.dataNotice.title',
  'support.ai.dataNotice.body',
  'support.ai.analyzing',
  'support.ai.answerTitle',
  'support.ai.feedbackQuestion',
  'support.ai.feedbackYes',
  'support.ai.feedbackNo',
  'support.ai.feedbackNoHint',
  'support.ai.feedbackFailed',
  'support.ai.resolved',
  'support.ai.escalated',
  'support.ai.sentToTeam',
  'support.ai.driverAction.try_other_connector',
  'support.ai.driverAction.check_payment_method',
  'support.ai.driverAction.retry_start',
  'support.ai.driverAction.check_vehicle_settings',
  'support.ai.driverAction.contact_operator',
  'support.ai.driverAction.wait_and_retry',
  'support.ai.driverAction.check_token_active',
  'ai.dataNotice.title',
  'ai.dataNotice.body',
  'errors.DRIVER_AI_NOTICE_OUTDATED',
  'errors.SUPPORT_CASE_AI_NOT_AWAITING_FEEDBACK',
];

describe('TC-AI-DR-UI-07 driver AI support locales', () => {
  it.each(Object.keys(LOCALES))('has every driver AI key filled in %s', (lang) => {
    const missing = AI_KEYS.filter((key) => {
      const text = value(LOCALES[lang], key);
      return typeof text !== 'string' || text.trim() === '';
    });
    expect(missing).toEqual([]);
  });

  it('has no driver AI key in another language that English lacks', () => {
    const enKeys = new Set(flatten(value(en, 'support.ai')).map(([k]) => k));
    for (const [lang, locale] of Object.entries(LOCALES)) {
      const extra = flatten(value(locale, 'support.ai'))
        .map(([k]) => k)
        .filter((k) => !enKeys.has(k));
      expect([lang, extra]).toEqual([lang, []]);
    }
  });

  it('has the driver data note in English, as verified against the AI data handling rule', () => {
    expect(value(en, 'support.ai.dataNotice.title')).toBe('What the AI receives');
    expect(value(en, 'support.ai.dataNotice.body')).toBe(
      'The AI reads your request and your own charging sessions, payments, reservations and the stations you used. Stored credentials, such as passwords, are never sent. Card numbers and IBANs are cut to their last 4 characters. Email addresses and phone numbers are masked. Charging card and token ids are shortened to their last 4 characters.',
    );
  });

  it('uses the short consent button labels', () => {
    expect(value(en, 'support.ai.choiceAi')).toBe('Ask AI first');
    expect(value(en, 'support.ai.choiceTeam')).toBe('Send to the team');
  });

  it('calls a driver 驾驶员 in Simplified Chinese, never 司机', () => {
    const texts = flatten(value(zh, 'support.ai'));
    expect(texts.filter(([, text]) => text.includes('司机'))).toEqual([]);
    expect(value(zh, 'ai.dataNotice.body')).toContain('驾驶员');
    expect(value(zh, 'support.ai.dataNotice.body')).toContain('驾驶员');
    expect(flatten(zh).filter(([, text]) => text.includes('司机'))).toEqual([]);
  });

  it('calls a driver 駕駛員 in Traditional Chinese, never 司機', () => {
    expect(flatten(zhTW).filter(([, text]) => text.includes('司機'))).toEqual([]);
    expect(value(zhTW, 'ai.dataNotice.body')).toContain('駕駛員');
    expect(value(zhTW, 'support.ai.dataNotice.body')).toContain('駕駛員');
  });
});

// The invoices, billing address and member billing keys (member invoices).
const BILLING_SECTIONS = ['invoices', 'billingAddress', 'fleetBilling'];
const BILLING_KEYS = [
  'account.invoices',
  'account.billingAddress',
  ...BILLING_SECTIONS.flatMap((section) =>
    flatten(value(en, section)).map(([k]) => `${section}.${k}`),
  ),
];

describe('member invoice locales', () => {
  it('has the member invoice keys in English', () => {
    expect(BILLING_KEYS).toEqual(
      expect.arrayContaining([
        'invoices.title',
        'invoices.downloadPdf',
        'invoices.loadMore',
        'billingAddress.nudge',
        'fleetBilling.billedToYouVia',
        'fleetBilling.stateMember.invoiced',
        'fleetBilling.memberSessionLine',
      ]),
    );
  });

  it.each(Object.keys(LOCALES))('has every member invoice key filled in %s', (lang) => {
    const missing = BILLING_KEYS.filter((key) => {
      const text = value(LOCALES[lang], key);
      return typeof text !== 'string' || text.trim() === '';
    });
    expect(missing).toEqual([]);
  });

  it('has no member invoice key in another language that English lacks', () => {
    const enKeys = new Set(BILLING_KEYS);
    for (const [lang, locale] of Object.entries(LOCALES)) {
      const extra = BILLING_SECTIONS.flatMap((section) =>
        flatten(value(locale, section)).map(([k]) => `${section}.${k}`),
      ).filter((k) => !enKeys.has(k));
      expect([lang, extra]).toEqual([lang, []]);
    }
  });

  it('keeps the placeholders of every member invoice text', () => {
    const placeholders = (text: unknown): string[] =>
      typeof text === 'string' ? (text.match(/\{\{\w+\}\}/g) ?? []).sort() : [];
    for (const [lang, locale] of Object.entries(LOCALES)) {
      const wrong = BILLING_KEYS.filter(
        (key) => placeholders(value(locale, key)).join() !== placeholders(value(en, key)).join(),
      );
      expect([lang, wrong]).toEqual([lang, []]);
    }
  });
});

// The Fleet Invitations screen, its Account row and Home notice, and the two
// refusals of an answer.
const INVITATION_KEYS = [
  ...flatten(value(en, 'fleetInvitations')).map(([k]) => `fleetInvitations.${k}`),
  'errors.FLEET_INVITATION_NOT_FOUND',
  'errors.FLEET_INVITATION_NOT_PENDING',
];

describe('fleet invitation locales', () => {
  it('has the fleet invitation keys in English', () => {
    expect(INVITATION_KEYS).toEqual(
      expect.arrayContaining([
        'fleetInvitations.title',
        'fleetInvitations.empty',
        'fleetInvitations.acceptConfirm',
        'fleetInvitations.declineConfirm',
        'fleetInvitations.billingMember',
        'fleetInvitations.notice',
      ]),
    );
  });

  it.each(Object.keys(LOCALES))('has every fleet invitation key filled in %s', (lang) => {
    const missing = INVITATION_KEYS.filter((key) => {
      const text = value(LOCALES[lang], key);
      return typeof text !== 'string' || text.trim() === '';
    });
    expect(missing).toEqual([]);
  });

  it('has no fleet invitation key in another language that English lacks', () => {
    const enKeys = new Set(INVITATION_KEYS);
    for (const [lang, locale] of Object.entries(LOCALES)) {
      const extra = flatten(value(locale, 'fleetInvitations'))
        .map(([k]) => `fleetInvitations.${k}`)
        .filter((k) => !enKeys.has(k));
      expect([lang, extra]).toEqual([lang, []]);
    }
  });

  it('keeps the placeholders of every fleet invitation text', () => {
    const placeholders = (text: unknown): string[] =>
      typeof text === 'string' ? (text.match(/\{\{\w+\}\}/g) ?? []).sort() : [];
    for (const [lang, locale] of Object.entries(LOCALES)) {
      const wrong = INVITATION_KEYS.filter(
        (key) => placeholders(value(locale, key)).join() !== placeholders(value(en, key)).join(),
      );
      expect([lang, wrong]).toEqual([lang, []]);
    }
  });
});

// The legal step, registration boxes and Legal Information, and the refusals an
// answer can get.
const LEGAL_KEYS = [
  ...flatten(value(en, 'legal')).map(([k]) => `legal.${k}`),
  'errors.LEGAL_ACCEPTANCE_REQUIRED',
  'errors.LEGAL_ACCEPTANCE_UNAVAILABLE',
  'errors.LEGAL_DOCUMENT_VERSION_STALE',
  'errors.LEGAL_DOCUMENT_NOT_FOUND',
];

describe('legal document locales', () => {
  it.each(Object.keys(LOCALES))('has every legal key filled in %s', (lang) => {
    const missing = LEGAL_KEYS.filter((key) => {
      const text = value(LOCALES[lang], key);
      return typeof text !== 'string' || text.trim() === '';
    });
    expect([lang, missing]).toEqual([lang, []]);
  });
});
