// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { resolveLocale } from '@/lib/number.generated';
import i18next from 'i18next';
import {
  formatCurrency,
  formatUnitPrice,
  uiLocale,
  formatEnergyWh,
  formatPowerKw,
  formatDateTime,
  formatDate,
  formatDay,
  formatRelative,
  formatDuration,
  formatDistance,
  formatStationDistance,
  formatMonth,
  formatFlatPrice,
  formatMonthDay,
  formatNumber,
  formatPercent,
  formatTime,
  formatWeekday,
} from '@/lib/format';

// Same cases as packages/lib/src/__tests__/currency.test.ts in the CSMS, so the
// app formats money like @evtivity/lib/currency.
describe('formatCurrency', () => {
  it('formats minor units in the given currency', () => {
    expect(formatCurrency(1250, 'USD')).toBe('$12.50');
    expect(formatCurrency(1250, 'EUR')).toBe('€12.50');
    expect(formatCurrency(-500, 'GBP')).toBe('-£5.00');
  });
  it('falls back to the code for an invalid currency', () => {
    expect(formatCurrency(1250, 'xx')).toBe('XX 12.50');
  });
  it('formats in the given locale', () => {
    expect(formatCurrency(1250, 'EUR', 'de')).toBe('12,50\u00a0€');
    expect(formatCurrency(123456, 'EUR', 'de')).toBe('1.234,56\u00a0€');
    expect(formatCurrency(1250, 'EUR', 'en')).toBe('€12.50');
  });
  it('falls back to en-US for an invalid locale', () => {
    expect(formatCurrency(1250, 'USD', 'not a locale!')).toBe('$12.50');
  });
  it.each([null, undefined, NaN])('returns n/a for %p', (value) => {
    expect(formatCurrency(value, 'USD')).toBe('n/a');
  });
});

describe('formatUnitPrice', () => {
  it('keeps up to four fraction digits', () => {
    expect(formatUnitPrice(0.256088, 'EUR')).toBe('€0.2561');
    expect(formatUnitPrice(0.1, 'USD')).toBe('$0.10');
  });
  it('uses the separators of the locale', () => {
    expect(formatUnitPrice(0.2561, 'EUR', 'de')).toBe('0,2561\u00a0€');
  });
  it('falls back to the code for an invalid currency', () => {
    expect(formatUnitPrice(0.256, 'xx')).toBe('XX 0.26');
  });
});

describe('resolveLocale', () => {
  it('canonicalizes a valid locale', () => {
    expect(resolveLocale('zh-tw')).toBe('zh-TW');
  });
  it('falls back to en-US for an invalid locale', () => {
    expect(resolveLocale('not a locale!')).toBe('en-US');
  });
  it('falls back to en-US when Intl returns no locale', () => {
    const spy = jest.spyOn(Intl, 'getCanonicalLocales').mockReturnValue([]);
    expect(resolveLocale('en')).toBe('en-US');
    spy.mockRestore();
  });
});

describe('uiLocale', () => {
  it('is "en" before i18next is initialized', () => {
    expect(uiLocale()).toBe('en');
  });
  it('follows the i18next language once initialized', async () => {
    // eslint-disable-next-line import/no-named-as-default-member -- init is the documented instance method on the default export.
    await i18next.init({ lng: 'de', resources: {} });
    expect(uiLocale()).toBe('de');
    expect(formatCurrency(1250, 'EUR')).toBe('12,50\u00a0€');
    expect(formatUnitPrice(0.2561, 'EUR')).toBe('0,2561\u00a0€');
    // eslint-disable-next-line import/no-named-as-default-member -- as above.
    await i18next.changeLanguage('en');
  });
});

describe('formatEnergyWh', () => {
  it('formats watt-hours as kWh', () => {
    expect(formatEnergyWh(2500)).toBe('2.50 kWh');
  });
  it.each([null, undefined, NaN])('returns n/a for %p', (value) => {
    expect(formatEnergyWh(value)).toBe('n/a');
  });
});

describe('formatPowerKw', () => {
  it('formats kilowatts', () => {
    expect(formatPowerKw(7.25)).toBe('7.3 kW');
  });
  it.each([null, undefined, NaN])('returns n/a for %p', (value) => {
    expect(formatPowerKw(value)).toBe('n/a');
  });
});

describe('formatDateTime', () => {
  it('formats a valid ISO timestamp', () => {
    expect(formatDateTime('2026-01-02T03:04:00Z')).not.toBe('n/a');
  });
  it('returns n/a for null', () => {
    expect(formatDateTime(null)).toBe('n/a');
  });
  it('returns n/a for an unparseable value', () => {
    expect(formatDateTime('not-a-date')).toBe('n/a');
  });
});

describe('formatDate', () => {
  it('formats a valid date', () => {
    expect(formatDate('2026-01-02T00:00:00Z')).not.toBe('n/a');
  });
  it('returns n/a for null', () => {
    expect(formatDate(null)).toBe('n/a');
  });
  it('returns n/a for an unparseable value', () => {
    expect(formatDate('nope')).toBe('n/a');
  });
});

describe('formatDay', () => {
  it('shows a calendar date as written, in any time zone', () => {
    expect(formatDay('2026-09-01')).toBe('Sep 1, 2026');
    expect(formatDay('2026-09-30')).toBe('Sep 30, 2026');
  });
  it('returns n/a for null and for a value that is not a calendar date', () => {
    expect(formatDay(null)).toBe('n/a');
    expect(formatDay('2026-09-01T00:00:00Z')).toBe('n/a');
    expect(formatDay('nope')).toBe('n/a');
  });
});

describe('formatRelative', () => {
  const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();
  it('returns n/a for null', () => {
    expect(formatRelative(null)).toBe('n/a');
  });
  it('returns n/a for an unparseable value', () => {
    expect(formatRelative('nope')).toBe('n/a');
  });
  it('reports a moment ago', () => {
    expect(formatRelative(ago(5_000))).toBe('just now');
  });
  it('reports minutes', () => {
    expect(formatRelative(ago(5 * 60_000))).toBe('5 min ago');
  });
  it('reports hours', () => {
    expect(formatRelative(ago(5 * 3_600_000))).toBe('5 h ago');
  });
  it('falls back to an absolute date past a day', () => {
    expect(formatRelative(ago(3 * 86_400_000))).not.toMatch(/ago/);
  });
});

describe('formatDuration', () => {
  it('returns n/a for an unparseable start', () => {
    expect(formatDuration('nope')).toBe('n/a');
  });
  it('formats sub-hour durations as minutes', () => {
    expect(formatDuration('2026-01-01T00:00:00Z', '2026-01-01T00:45:00Z')).toBe('45m');
  });
  it.each([
    ['00:37', '1m'],
    ['07:42', '8m'],
    ['07:29', '7m'],
    ['59:40', '1h 0m'],
  ])('rounds %s to the nearest minute, as the portal, dashboard and emails do', (length, text) => {
    expect(formatDuration('2026-01-01T00:00:00Z', `2026-01-01T00:${length}Z`)).toBe(text);
  });
  it('formats multi-hour durations with hours and minutes', () => {
    expect(formatDuration('2026-01-01T00:00:00Z', '2026-01-01T02:30:00Z')).toBe('2h 30m');
  });
  it('counts a session that starts after the clock of the phone as 0 minutes', () => {
    expect(formatDuration(new Date(Date.now() + 90_000).toISOString())).toBe('0m');
    expect(formatDuration('2026-01-01T01:00:00Z', '2026-01-01T00:00:00Z')).toBe('n/a');
  });
  it('measures against now when no end is given', () => {
    const start = new Date(Date.now() - 90 * 60_000).toISOString();
    expect(formatDuration(start)).toBe('1h 30m');
  });
});

describe('formatDistance', () => {
  it.each(['miles', 'mi', undefined, null])('estimates miles for the unit %p', (unit) => {
    expect(formatDistance(10_000, unit)).toBe('35 mi');
  });
  it('converts to kilometers like the driver portal', () => {
    expect(formatDistance(10_000, 'km')).toBe('56 km');
  });
  it('honors a custom efficiency', () => {
    expect(formatDistance(10_000, 'miles', 4)).toBe('40 mi');
    expect(formatDistance(10_000, 'km', 4)).toBe('64 km');
  });
  it('groups thousands in the UI language', async () => {
    // eslint-disable-next-line import/no-named-as-default-member -- init is the documented instance method on the default export.
    await i18next.init({ lng: 'en', resources: {} });
    expect(formatDistance(400_000, 'miles')).toBe('1,400 mi');
    // eslint-disable-next-line import/no-named-as-default-member -- as above.
    await i18next.changeLanguage('de');
    expect(formatDistance(400_000, 'km')).toBe('2.253 km');
  });
  it.each([null, undefined, NaN])('returns n/a for %p', (value) => {
    expect(formatDistance(value, 'km')).toBe('n/a');
  });
});

describe('formatStationDistance', () => {
  beforeEach(async () => {
    // eslint-disable-next-line import/no-named-as-default-member -- init is the documented instance method on the default export.
    await i18next.init({ lng: 'en', resources: {} });
  });
  it('shows kilometers with one decimal', () => {
    expect(formatStationDistance(5, 'km')).toBe('5.0 km');
    expect(formatStationDistance(12.34, 'km')).toBe('12.3 km');
  });
  it.each(['miles', 'mi'])('converts to miles for the unit %p', (unit) => {
    expect(formatStationDistance(12.3, unit)).toBe('7.6 mi');
  });
  it('keeps one decimal for short distances', () => {
    expect(formatStationDistance(0, 'miles')).toBe('0.0 mi');
    expect(formatStationDistance(0.1, 'km')).toBe('0.1 km');
    expect(formatStationDistance(0.3, 'miles')).toBe('0.2 mi');
  });
  it.each([undefined, null])('shows kilometers without a driver (%p)', (unit) => {
    expect(formatStationDistance(2.5, unit)).toBe('2.5 km');
  });
  it('uses the number format of the UI language', async () => {
    // eslint-disable-next-line import/no-named-as-default-member -- as above.
    await i18next.changeLanguage('de');
    expect(formatStationDistance(2.5, 'km')).toBe('2,5 km');
  });
});

describe('before the language is ready', () => {
  it('writes English words', () => {
    jest.isolateModules(() => {
      const early = require('@/lib/format') as typeof import('@/lib/format');
      expect(early.formatDuration('2026-01-01T00:00:00Z', '2026-01-01T02:30:00Z')).toBe('2h 30m');
      expect(early.formatDate(null)).toBe('n/a');
    });
  });
});

describe('formatMonth', () => {
  // eslint-disable-next-line import/no-named-as-default-member -- as above.
  beforeAll(() => i18next.changeLanguage('en'));
  it('formats a long month with year by default', () => {
    expect(formatMonth('2026-01')).toBe('January 2026');
  });
  it('formats a short month without the year', () => {
    expect(formatMonth('2026-03', { month: 'short', year: false })).toBe('Mar');
  });
  it('returns n/a for an unparseable key', () => {
    expect(formatMonth('nope')).toBe('n/a');
  });
});

describe('formats of the app language', () => {
  const at = '2026-12-09T17:05:00';

  // Every language with its own words and order, and never US English beside them.
  it.each([
    ['en', 'Dec 9, 2026, 5:05 PM', 'Dec 9, 2026', '5:05 PM', 'December 2026', 'Dec 31'],
    ['de', '9. Dez. 2026, 17:05', '9. Dez. 2026', '17:05', 'Dezember 2026', '31. Dez.'],
    ['es', '9 dic 2026, 17:05', '9 dic 2026', '17:05', 'diciembre de 2026', '31 dic'],
    ['zh', '2026年12月9日 17:05', '2026年12月9日', '17:05', '2026年12月', '12月31日'],
    ['zh-TW', '2026年12月9日 下午5:05', '2026年12月9日', '下午5:05', '2026年12月', '12月31日'],
  ])('writes dates and times in %s', async (lng, dateTime, date, time, month, day) => {
    // eslint-disable-next-line import/no-named-as-default-member -- as above.
    await i18next.changeLanguage(lng);
    const plain = (s: string): string => s.replace(/[\u202f\u00a0]/g, ' ');
    expect(plain(formatDateTime(at))).toBe(dateTime);
    expect(formatDate(at)).toBe(date);
    expect(plain(formatTime(at))).toBe(time);
    expect(formatMonth('2026-12')).toBe(month);
    expect(formatMonthDay('12-31')).toBe(day);
  });

  it.each([
    ['en', '29.05 kWh', '7.4 kW', '1,234.5', '$10.00'],
    ['de', '29,05 kWh', '7,4 kW', '1.234,5', '10,00 $'],
    ['es', '29,05 kWh', '7,4 kW', '1234,5', '10,00 US$'],
  ])('writes numbers in %s', async (lng, energy, power, number, price) => {
    // eslint-disable-next-line import/no-named-as-default-member -- as above.
    await i18next.changeLanguage(lng);
    expect(formatEnergyWh(29_050)).toBe(energy);
    expect(formatPowerKw(7.4)).toBe(power);
    expect(formatNumber(1234.5, 1)).toBe(number);
    expect(formatFlatPrice(9.999, 'USD').replace('\u00a0', ' ')).toBe(price);
    expect(formatPercent(79.6)).toBe('80%');
  });

  it('names a day of the week and the words of the language', async () => {
    // eslint-disable-next-line import/no-named-as-default-member -- as above.
    await i18next.init({
      lng: 'de',
      resources: { de: { translation: { common: { na: 'k.A.', justNow: 'gerade eben' } } } },
    });
    expect(formatWeekday(at)).toBe('Mi., 9.');
    expect(formatDate(null)).toBe('k.A.');
    expect(formatRelative(new Date().toISOString())).toBe('gerade eben');
  });
});
