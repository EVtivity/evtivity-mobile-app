// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import i18next, { type TFunction } from 'i18next';
import { creditCardLabel } from '@/lib/card-label';
import { formatDateTime, isOtherTimeZone } from '@/lib/format';
import {
  formatWindow,
  freeCancelUntil,
  inCancellationWindow,
  reservationChargeAmount,
  reservationFeeLabel,
  type ReservationCharge,
} from '@/lib/reservation-fee';
import { upcomingSlots } from '@/lib/reservation-slots';
import { isTimeRestriction, restrictionLabel } from '@/lib/restrictions';
import { initTestI18n } from '@/test-utils/i18n';

// eslint-disable-next-line import/no-named-as-default-member -- the instance method.
const t = i18next.t.bind(i18next) as TFunction;
beforeAll(initTestI18n);

describe('reservation fees', () => {
  it('names the amount charged with its tax', () => {
    expect(reservationFeeLabel(t, { grossCents: 758, taxRate: 0.0825 }, 'USD')).toBe(
      '$7.58 incl. 8.25% tax',
    );
    expect(reservationFeeLabel(t, { grossCents: 700, taxRate: 0 }, 'USD')).toBe('$7.00');
  });

  it.each([
    [1, '1 minute'],
    [45, '45 minutes'],
    [60, '1 hour'],
    [90, '1.5 hours'],
    [1440, '24 hours'],
  ])('counts a window of %d minutes as %s', (minutes, words) => {
    expect(formatWindow(t, minutes)).toBe(words);
  });

  it('is due less than the window before the start, in whole minutes like the server', () => {
    const start = Date.parse('2026-12-24T12:00:00Z');
    const r = { startsAt: '2026-12-24T12:00:00Z', createdAt: '2026-12-24T08:00:00Z' };
    expect(freeCancelUntil(r, 60)).toBe(start - 3_600_000);
    expect(inCancellationWindow(r, 60, start - 3_600_000)).toBe(false);
    expect(inCancellationWindow(r, 60, start - 3_599_000)).toBe(true);
    expect(inCancellationWindow(r, 0, start)).toBe(false);
    // Without a start it began when it was made.
    expect(inCancellationWindow({ ...r, startsAt: null }, 60)).toBe(true);
    expect(freeCancelUntil({ ...r, startsAt: null }, 60)).toBe(Date.parse('2026-12-24T07:00:00Z'));
  });

  it('shows what was charged, refunded or is still open', () => {
    const charge = { status: 'charged', amountCents: 758, refundedCents: 0, currency: 'USD' };
    const words = (over: object): string =>
      reservationChargeAmount({ ...charge, ...over } as unknown as ReservationCharge, t);
    expect(words({})).toBe('$7.58');
    expect(words({ refundedCents: 200 })).toBe('$7.58, $2.00 refunded');
    expect(words({ status: 'failed', amountCents: 0 })).toBe('Could not be charged');
    expect(words({ status: 'pending' })).toBe('Being charged');
  });
});

describe('creditCardLabel', () => {
  it('names the credit card as it is printed', () => {
    expect(creditCardLabel({ cardBrand: 'visa', cardLast4: '4242' }, t)).toBe('Visa •••• 4242');
    expect(creditCardLabel({ cardBrand: '', cardLast4: null }, t)).toBe('Credit card');
  });
});

describe('restrictionLabel', () => {
  it.each([
    [null, null],
    [{}, null],
    [{ daysOfWeek: [9] }, null],
    [{ energyThresholdKwh: 20 }, 'Above 20 kWh'],
    [{ holidays: true }, 'Holiday rate'],
    [{ dateRange: { startDate: '11-15', endDate: '02-29' } }, 'Seasonal rate Nov 15 – Feb 29'],
    [{ daysOfWeek: [1, 2] }, 'Mon, Tue all day'],
    [
      { daysOfWeek: [1], timeRange: { startTime: '17:00', endTime: '20:00' } },
      'Mon 5:00 PM–8:00 PM',
    ],
    [{ daysOfWeek: [5, 1, 2, 3, 4] }, 'Mon–Fri all day'],
    [{ daysOfWeek: [0, 6, 3] }, 'Wed, Sat, Sun all day'],
  ])('writes %p as %p', (restriction, words) => {
    expect(restrictionLabel(restriction, t)?.replace(/\s/g, ' ') ?? null).toBe(words);
  });

  it('knows which ones count on a clock', () => {
    expect(isTimeRestriction({ daysOfWeek: [1] })).toBe(true);
    expect(isTimeRestriction({ timeRange: { startTime: '1', endTime: '2' } })).toBe(true);
    expect(isTimeRestriction({ holidays: true })).toBe(false);
    expect(isTimeRestriction(null)).toBe(false);
  });
});

describe('upcomingSlots', () => {
  it('lists the start times still ahead, by the days at the site', () => {
    const now = Date.parse('2026-12-24T18:10:00Z');
    const [today, tomorrow, ...rest] = upcomingSlots(now, 'America/Chicago', 3);
    expect(new Date(today?.slots[0] ?? 0).toISOString()).toBe('2026-12-24T18:30:00.000Z');
    expect(today?.slots).toHaveLength(23);
    expect(new Date(tomorrow?.slots[0] ?? 0).toISOString()).toBe('2026-12-25T06:00:00.000Z');
    expect(rest.map((d) => d.slots.length)).toEqual([48]);
  });
});

describe('time zones', () => {
  it('shows a time on the clock of the site, or of the phone for an unknown one', () => {
    const at = '2026-12-24T18:00:00Z';
    expect(formatDateTime(at, 'Asia/Kolkata').replace(/\s/g, ' ')).toBe('Dec 24, 2026, 11:30 PM');
    expect(formatDateTime(at, 'Not/AZone')).toBe(formatDateTime(at));
    expect(isOtherTimeZone(null)).toBe(false);
    expect(isOtherTimeZone('Asia/Kathmandu')).toBe(true);
  });
});
