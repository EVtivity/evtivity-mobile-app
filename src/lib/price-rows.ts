// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { TFunction } from 'i18next';
import { formatFlatPrice, formatUnitPrice } from './format';
import {
  priceForDisplay,
  resolveTaxBasis,
  type PriceDisplay,
  type TaxBasis,
} from './price-display';
import type { ListPricing, PriceParts } from '@/features/charge';
import type { SessionCurrentPrice } from '@/lib/types';

export type PricePart = 'charging' | 'energy' | 'time' | 'session' | 'idle' | 'reservation';

export interface PriceRow {
  part: PricePart;
  value: string;
  /** When the part is due, for the parts a driver may not expect. */
  hint: string | null;
}

export interface PriceFormat {
  currency: string;
  basis: TaxBasis;
  priceDisplay: PriceDisplay;
}

/** Keeps "$0.45/min" on one line: Android breaks a line after a slash. */
const NO_BREAK = '\u2060';

export const amountOf = (value: string | null | undefined): number => Number(value ?? 0);

/**
 * The parts of a tariff above 0, each with its unit, in the driver's price
 * display. An older server does not say when the idle fee starts, so nothing
 * is claimed about it.
 */
export function priceRows(
  prices: PriceParts,
  format: PriceFormat,
  idleGraceMinutes: number | undefined,
  t: TFunction,
): PriceRow[] {
  const rate = amountOf(prices.taxRate);
  const shown = (price: number): number =>
    priceForDisplay(price, rate, format.priceDisplay, format.basis);
  const per = (price: number, unit: string): string =>
    `${formatUnitPrice(shown(price), format.currency)}/${NO_BREAK}${unit}`;
  const minute = t('charge.unitMin');
  const time = amountOf(prices.pricePerMinute);
  const idleHint =
    idleGraceMinutes == null
      ? null
      : [
          idleGraceMinutes > 0
            ? t('charge.price.idleAfter', { count: idleGraceMinutes })
            : t('charge.price.idleAtOnce'),
          // Both run for the same minutes, so the driver reads it before parking on.
          ...(time > 0 ? [t('charge.price.idleAndTime')] : []),
        ].join(' ');
  const rows: [PricePart, number, (price: number) => string, string | null][] = [
    ['energy', amountOf(prices.pricePerKwh), (p) => per(p, 'kWh'), null],
    ['time', time, (p) => per(p, minute), null],
    [
      'session',
      amountOf(prices.pricePerSession),
      // A flat amount, shown rounded to the cent as it is billed.
      (p) => formatFlatPrice(shown(p), format.currency),
      t('charge.price.sessionHint'),
    ],
    ['idle', amountOf(prices.idleFeePricePerMinute), (p) => per(p, minute), idleHint],
    [
      'reservation',
      amountOf(prices.reservationFeePerMinute),
      (p) => per(p, minute),
      t('charge.price.reservationHint'),
    ],
  ];
  const priced = rows
    .filter(([, amount]) => amount > 0)
    .map(([part, amount, write, hint]): PriceRow => ({ part, value: write(amount), hint }));
  // Only fees around the charging: say that the charging itself costs nothing.
  return priced.length > 0 && priced.every((r) => r.part === 'idle' || r.part === 'reservation')
    ? [{ part: 'charging', value: t('charge.pricingFree'), hint: null }, ...priced]
    : priced;
}

/** The same parts as one line: "$0.68/kWh, $0.10/min, start $2.50, idle $0.50/min". */
export function compactPrices(rows: PriceRow[], t: TFunction): string {
  if (rows.length === 0) return t('charge.pricingFree');
  return rows
    .map(({ part, value }) =>
      part === 'session' || part === 'idle' || part === 'reservation'
        ? t(`charge.price.short.${part}`, { price: value })
        : value,
    )
    .map((text) => text.replace(/ /g, '\u00a0')) // A line breaks between the parts, never inside one.
    .join(', ');
}

/** One line of prices with whether tax comes on top, for a place without a tax note. */
function priceLine(prices: PriceParts, format: PriceFormat, t: TFunction): string {
  const rows = priceRows(prices, format, undefined, t);
  const line = compactPrices(rows, t);
  if (rows.length === 0 || amountOf(prices.taxRate) <= 0) return line;
  return t(format.priceDisplay === 'gross' ? 'common.amountInclTax' : 'common.amountPlusTax', {
    amount: line,
  });
}

/** What charging costs now at a charger of a list: one line, or one each for AC and DC. */
export function listPriceLines(
  pricing: ListPricing | null | undefined,
  priceDisplay: PriceDisplay | null,
  t: TFunction,
): string[] {
  if (pricing == null) return [];
  if (pricing.prices.length === 0) return pricing.isFree ? [t('charge.pricingFree')] : [];
  // Not one way first and then the other.
  if (priceDisplay == null) return [];
  const format = {
    currency: pricing.currency,
    basis: resolveTaxBasis(pricing.taxBasis),
    priceDisplay,
  };
  return pricing.prices.map((prices) => {
    const line = priceLine(prices, format, t);
    if (prices.chargingKind == null) return line;
    const kind = t(
      prices.chargingKind === 'ac' ? 'charge.chargingKindAc' : 'charge.chargingKindDc',
    );
    return `${kind}: ${line}`;
  });
}

/** The prices a running session is charged with now, null when the server names none. */
export function currentPriceLine(
  price: SessionCurrentPrice | null | undefined,
  currency: string,
  priceDisplay: PriceDisplay | null,
  t: TFunction,
): string | null {
  if (price == null || priceDisplay == null) return null;
  return priceLine(price, { currency, basis: resolveTaxBasis(price.taxBasis), priceDisplay }, t);
}
