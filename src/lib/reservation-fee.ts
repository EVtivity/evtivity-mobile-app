// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { TFunction } from 'i18next';
import { formatCurrency, formatNumber } from '@/lib/format';
import { formatTaxRatePercent } from '@/lib/price-display';

// The fees of a reservation as the driver portal words them. Every amount
// comes from the API, priced by the engine that also charges it: the app only
// formats it.

/** A fee as it is charged, tax included. */
export interface ReservationFee {
  grossCents: number;
  /** Tax rate included in grossCents, as a fraction. */
  taxRate: number;
}

/** GET /v1/portal/chargers/:stationId/reservation-quote. */
export interface ReservationQuote {
  /** Names these fees; the reservation sends it back. Absent from older servers. */
  termsKey?: string;
  currency: string;
  reservationFee: {
    pricePerMinute: string;
    taxBasis: string;
    taxRate: number;
    maxGrossCents: number;
  } | null;
  cancellationFee: (ReservationFee & { windowMinutes: number; dueNow: boolean }) | null;
}

/** A cancellation fee, or the fee of a reservation nobody came to, as it was charged. */
export interface ReservationCharge {
  id: number;
  reservationId: string | null;
  type: 'cancellation' | 'no_show';
  status: 'charged' | 'pending' | 'failed';
  amountCents: number;
  refundedCents: number;
  currency: string;
  chargedAt: string;
  stationName: string | null;
  siteName: string | null;
}

/** "3,57 € inkl. 19 % Steuer": the amount charged, with the tax in it. */
export function reservationFeeLabel(t: TFunction, fee: ReservationFee, currency: string): string {
  const amount = formatCurrency(fee.grossCents, currency);
  return fee.taxRate > 0
    ? t('reservations.feeInclTax', { amount, rate: formatTaxRatePercent(fee.taxRate) })
    : amount;
}

/** The cancellation window as a driver counts it: "24 hours", "1.5 hours", "45 minutes". */
export function formatWindow(t: TFunction, minutes: number): string {
  if (minutes < 60) {
    return t('common.minutes', { count: minutes, value: formatNumber(minutes, 0) });
  }
  const hours = minutes / 60;
  return t('common.hours', { count: hours, value: formatNumber(hours, 1, 0) });
}

interface Cancellable {
  startsAt: string | null;
  createdAt: string;
}

/** The moment from which cancelling costs the fee: the window before the start. */
export function freeCancelUntil(r: Cancellable, windowMinutes: number): number {
  return new Date(r.startsAt ?? r.createdAt).getTime() - windowMinutes * 60_000;
}

/** Whether a cancel now falls in the window. Mirrors the server, in whole minutes. */
export function inCancellationWindow(
  r: Cancellable,
  windowMinutes: number,
  now: number = Date.now(),
): boolean {
  if (windowMinutes <= 0) return false;
  const start = new Date(r.startsAt ?? r.createdAt).getTime();
  return Math.floor((start - now) / 60_000) < windowMinutes;
}

/** The amount of a charge, or that it is still open. A failed one took nothing. */
export function reservationChargeAmount(charge: ReservationCharge, t: TFunction): string {
  if (charge.status !== 'charged') return t(`reservationCharges.status.${charge.status}`);
  const amount = formatCurrency(charge.amountCents, charge.currency);
  return charge.refundedCents > 0
    ? t('reservationCharges.refunded', {
        amount,
        refund: formatCurrency(charge.refundedCents, charge.currency),
      })
    : amount;
}
