// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import i18next from 'i18next';

// Formatting helpers mirroring the portal css-spec data-formatting rules.
// Currency is stored in cents. Empty values render as "n/a", never null/NaN.
// Everything a driver reads as a date, a time, a number or an amount goes
// through this file, in the app language: format-source-guard.test.ts fails on
// a format made anywhere else.

const FALLBACK_LOCALE = 'en-US';

// Returns the locale when Intl supports it, otherwise "en-US". Mirrors
// resolveLocale in @evtivity/lib/number.
export function resolveLocale(locale: string): string {
  try {
    return Intl.getCanonicalLocales(locale)[0] ?? FALLBACK_LOCALE;
  } catch {
    return FALLBACK_LOCALE;
  }
}

// The selected UI language, which drives number and currency formatting. Read
// from the global i18next instance that @/lib/i18n initializes, and "en" before
// initialization (e.g. in unit tests).
export function uiLocale(): string {
  return i18next.isInitialized ? i18next.language : 'en';
}

// A short text of the app language. The fallback serves before i18next is ready.
function words(key: string, fallback: string, values: Record<string, number> = {}): string {
  // eslint-disable-next-line import/no-named-as-default-member -- t of the instance the app initializes.
  if (i18next.isInitialized) return i18next.t(key, { defaultValue: fallback, ...values });
  return fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(values[name]));
}

function na(): string {
  return words('common.na', 'n/a');
}

function isMissing(value: number | null | undefined): value is null | undefined {
  return value == null || Number.isNaN(value);
}

// A number in the UI language with `min` to `max` fraction digits.
export function formatNumber(value: number, max: number, min: number = max): string {
  return new Intl.NumberFormat(resolveLocale(uiLocale()), {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
  }).format(value);
}

// Formats cents in a currency (the session's, else the company currency) in the
// UI language, e.g. 1250 EUR as "€12.50" (en) or "12,50 €" (de). Falls back to
// "CODE 12.50" when the code is not a valid ISO 4217 currency. Mirrors
// formatCurrencyAmount in @evtivity/lib/currency.
export function formatCurrency(
  cents: number | null | undefined,
  currency: string,
  locale: string = uiLocale(),
): string {
  if (isMissing(cents)) return na();
  try {
    return new Intl.NumberFormat(resolveLocale(locale), { style: 'currency', currency }).format(
      cents / 100,
    );
  } catch {
    return `${currency.toUpperCase()} ${(cents / 100).toFixed(2)}`;
  }
}

// Formats a unit price in major units (e.g. a tariff rate of 0.2561 EUR/kWh)
// with 2 to 4 fraction digits, so rates finer than a cent are not rounded away.
// Falls back like formatCurrency. Mirrors formatUnitPrice in
// @evtivity/lib/currency.
export function formatUnitPrice(
  amount: number,
  currency: string,
  locale: string = uiLocale(),
): string {
  try {
    return new Intl.NumberFormat(resolveLocale(locale), {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(amount);
  } catch {
    return `${currency.toUpperCase()} ${amount.toFixed(2)}`;
  }
}

// A flat price in major units, rounded to the cent as it is billed.
export function formatFlatPrice(amount: number, currency: string): string {
  return formatCurrency(Math.round(amount * 100), currency);
}

export function formatEnergyWh(wh: number | null | undefined): string {
  return isMissing(wh) ? na() : `${formatNumber(wh / 1000, 2)} kWh`;
}

export function formatPowerKw(kw: number | null | undefined): string {
  return isMissing(kw) ? na() : `${formatNumber(kw, 1)} kW`;
}

export function formatPercent(value: number): string {
  return `${formatNumber(value, 0)}%`;
}

type Instant = string | number | Date | null | undefined;

const DAY = { month: 'short', day: 'numeric', year: 'numeric' } as const;
const CLOCK = { hour: 'numeric', minute: '2-digit' } as const;

function formatInstant(value: Instant, options: Intl.DateTimeFormatOptions): string {
  if (value == null) return na();
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return na();
  return new Intl.DateTimeFormat(resolveLocale(uiLocale()), options).format(d);
}

// A time zone the phone does not know falls back to the phone's own.
function inZone(timeZone: string | null | undefined): { timeZone?: string } {
  if (timeZone == null) return {};
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return { timeZone };
  } catch {
    return {};
  }
}

// "Dec 24, 2026, 2:18 AM" (en), "24. Dez. 2026, 02:18" (de), as in the portal.
// With a time zone: on the clock there (a reservation counts at the site).
export function formatDateTime(value: Instant, timeZone?: string | null): string {
  return formatInstant(value, { ...DAY, ...CLOCK, ...inZone(timeZone) });
}

export function formatDate(value: Instant, timeZone?: string | null): string {
  return formatInstant(value, { ...DAY, ...inZone(timeZone) });
}

export function formatTime(value: Instant, timeZone?: string | null): string {
  return formatInstant(value, { ...CLOCK, ...inZone(timeZone) });
}

// A day to pick from a short list: "Thu 24" (en), "Do. 24." (de).
export function formatWeekday(value: Instant, timeZone?: string | null): string {
  return formatInstant(value, { weekday: 'short', day: 'numeric', ...inZone(timeZone) });
}

// Tells the days of a time zone apart. Never shown.
export function formatDayKey(value: Instant, timeZone?: string | null): string {
  return formatDate(value, timeZone);
}

/** Whether the clock of the site shows another time than the phone now. */
export function isOtherTimeZone(timeZone: string | null | undefined, now = Date.now()): boolean {
  return timeZone != null && formatDateTime(now, timeZone) !== formatDateTime(now);
}

// A calendar date without a time (YYYY-MM-DD, such as an invoice period) shows
// as written in every time zone, in the formatDate style.
export function formatDay(value: string | null | undefined): string {
  if (value == null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return na();
  return formatInstant(`${value}T00:00:00Z`, { ...DAY, timeZone: 'UTC' });
}

// A day of every year (MM-DD, the season of a price): "Nov 1".
export function formatMonthDay(monthDay: string): string {
  return formatInstant(`2024-${monthDay}T00:00:00Z`, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatRelative(value: string | null | undefined): string {
  if (value == null) return na();
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) return na();
  const min = Math.floor((Date.now() - ms) / 60_000);
  if (min < 1) return words('common.justNow', 'just now');
  if (min < 60) return words('common.minutesAgo', '{{n}} min ago', { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return words('common.hoursAgo', '{{n}} h ago', { n: h });
  return formatDate(value);
}

export function formatDuration(start: string, end?: string | null): string {
  const startMs = new Date(start).getTime();
  const endMs = end != null ? new Date(end).getTime() : Date.now();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return na();
  // To the nearest minute, as the portal, the dashboard and the emails.
  const totalMin = Math.max(0, Math.round((endMs - startMs) / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0
    ? words('common.durationHours', '{{h}}h {{m}}m', { h, m })
    : words('common.durationMinutes', '{{m}}m', { m });
}

const KM_PER_MILE = 1.60934;

// Estimates the range added by a charge, in the driver's distance unit: kilometers
// for "km", miles for anything else. A whole number in the UI language, e.g. 1234 mi
// as "1,234 mi" (en) or "1.234 mi" (de). Mirrors formatDistance in the driver portal.
export function formatDistance(
  energyWh: number | null | undefined,
  unit: string | null | undefined,
  efficiencyMiPerKwh = 3.5,
): string {
  if (isMissing(energyWh)) return na();
  const miles = (energyWh / 1000) * efficiencyMiPerKwh;
  const [value, label] = unit === 'km' ? [miles * KM_PER_MILE, 'km'] : [miles, 'mi'];
  return `${formatNumber(value, 0)} ${label}`;
}

// Formats the distance to a station in the driver's unit, one decimal in the UI
// language, e.g. "1.2 km" or "0.7 mi". Kilometers without a unit (nobody signed in).
export function formatStationDistance(km: number, unit: string | null | undefined): string {
  const [value, label] = unit == null || unit === 'km' ? [km, 'km'] : [km / KM_PER_MILE, 'mi'];
  return `${formatNumber(value, 1)} ${label}`;
}

// Format a "YYYY-MM" key as a UTC month label, e.g. "January 2026" or "Jan".
export function formatMonth(
  month: string,
  opts: { month?: 'long' | 'short'; year?: boolean } = {},
): string {
  const { month: style = 'long', year = true } = opts;
  return formatInstant(`${month}-01T00:00:00Z`, {
    month: style,
    ...(year ? { year: 'numeric' as const } : {}),
    timeZone: 'UTC',
  });
}
