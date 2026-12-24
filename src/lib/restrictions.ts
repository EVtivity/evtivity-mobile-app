// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { TFunction } from 'i18next';
import { formatMonthDay } from '@/lib/format';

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
  const days = (r.daysOfWeek ?? []).flatMap((d) => {
    const key = DAYS[d];
    return key != null ? [t(`charge.day.${key}`)] : [];
  });
  const parts = days.length > 0 ? [days.join(', ')] : [];
  if (r.timeRange != null) parts.push(`${r.timeRange.startTime}–${r.timeRange.endTime}`);
  // Days without a time window apply for the whole day.
  else if (parts.length > 0) parts.push(t('charge.restrictionAllDay'));
  return parts.length > 0 ? parts.join(' ') : null;
}

/** True when the restriction depends on the time of day or the day of the week. */
export function isTimeRestriction(r: TariffRestrictions | null | undefined): boolean {
  return r?.timeRange != null || (r?.daysOfWeek ?? []).length > 0;
}
