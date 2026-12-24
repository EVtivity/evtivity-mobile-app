// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { TFunction } from 'i18next';
import { formatMonthDay, formatTime } from '@/lib/format';

/** When a price applies: null for every time. Mirrors the CSMS tariff restrictions. */
export interface TariffRestrictions {
  timeRange?: { startTime: string; endTime: string };
  /** 0 is Sunday. */
  daysOfWeek?: number[];
  /** MM-DD, every year. */
  dateRange?: { startDate: string; endDate: string };
  holidays?: boolean;
  energyThresholdKwh?: number;
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** Days of the week from Monday on, three or more in a row as a span: "Mon–Fri", "Sat, Sun". */
function formatDays(days: readonly number[], t: TFunction): string {
  const name = (sinceMonday: number): string => t(`charge.day.${DAYS[(sinceMonday + 1) % 7]}`);
  const spans: [first: number, last: number][] = [];
  const sorted = [...new Set(days)].map((d) => (d + 6) % 7).sort((a, b) => a - b);
  for (const day of sorted) {
    const span = spans.at(-1);
    if (span?.[1] === day - 1) span[1] = day;
    else spans.push([day, day]);
  }
  return spans
    .map(([first, last]) =>
      first === last ? name(first) : `${name(first)}${last - first > 1 ? '–' : ', '}${name(last)}`,
    )
    .join(', ');
}

/** A time of a tariff ("17:00") as the language writes it: "5:00 PM", "17:00". */
const wallClock = (time: string): string => formatTime(`2024-01-01T${time}:00Z`, 'UTC');

/** The restriction in words, as the driver portal writes it; null without one. */
export function restrictionLabel(
  r: TariffRestrictions | null | undefined,
  t: TFunction,
): string | null {
  if (r == null) return null;
  if (r.energyThresholdKwh != null) {
    return t('charge.restrictionEnergyThreshold', { kwh: r.energyThresholdKwh });
  }
  if (r.holidays === true) return t('charge.restrictionHolidays');
  if (r.dateRange != null) {
    return t('charge.restrictionDateRange', {
      start: formatMonthDay(r.dateRange.startDate),
      end: formatMonthDay(r.dateRange.endDate),
    });
  }
  const days = (r.daysOfWeek ?? []).filter((d) => d in DAYS);
  const parts = days.length > 0 ? [formatDays(days, t)] : [];
  if (r.timeRange != null) {
    parts.push(`${wallClock(r.timeRange.startTime)}–${wallClock(r.timeRange.endTime)}`);
  }
  // Days without a time window apply for the whole day.
  else if (parts.length > 0) parts.push(t('charge.restrictionAllDay'));
  return parts.length > 0 ? parts.join(' ') : null;
}

/** True when the restriction depends on the time of day or the day of the week. */
export function isTimeRestriction(r: TariffRestrictions | null | undefined): boolean {
  return r?.timeRange != null || (r?.daysOfWeek ?? []).length > 0;
}
