// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import i18next from 'i18next';
import { initTestI18n } from '@/test-utils/i18n';
import { currentPriceLine, listPriceLines } from '@/lib/price-rows';
import type { ListPricing } from '@/features/charge';

const NBSP = ' ';
const t = i18next.t;
const none = {
  pricePerKwh: null,
  pricePerMinute: null,
  pricePerSession: null,
  idleFeePricePerMinute: null,
  taxRate: null,
};
const pricing = (prices: ListPricing['prices'], more: Partial<ListPricing> = {}): ListPricing => ({
  currency: 'EUR',
  taxBasis: 'net',
  isFree: false,
  prices,
  ...more,
});

beforeAll(async () => {
  await initTestI18n();
});

describe('prices of a charger in a list', () => {
  it('shows them as the driver chose: with tax, or with the note that it comes on top', () => {
    const one = pricing([
      { ...none, chargingKind: null, pricePerKwh: '0.40', pricePerSession: '1', taxRate: '0.19' },
    ]);
    expect(listPriceLines(one, 'gross', t)).toEqual([
      `€0.476/\u2060kWh, start${NBSP}€1.19 incl. tax`,
    ]);
    expect(listPriceLines(one, 'net', t)).toEqual([`€0.40/\u2060kWh, start${NBSP}€1.00 plus tax`]);
  });

  it('names AC and DC where they differ', () => {
    const two = pricing([
      { ...none, chargingKind: 'ac', pricePerKwh: '0.40' },
      { ...none, chargingKind: 'dc', pricePerKwh: '0.60' },
    ]);
    expect(listPriceLines(two, 'net', t)).toEqual(['AC: €0.40/\u2060kWh', 'DC: €0.60/\u2060kWh']);
  });

  it('names the kind of a price that is not the whole charger’s, free ones too', () => {
    const only = (kind: 'ac' | 'dc', pricePerKwh: string): string[] =>
      listPriceLines(pricing([{ ...none, chargingKind: kind, pricePerKwh }]), 'net', t);
    expect(only('ac', '0.40')).toEqual(['AC: €0.40/\u2060kWh']);
    expect(only('dc', '0')).toEqual(['DC: Free']);
  });

  it('says free, and nothing where no price is known', () => {
    expect(listPriceLines(pricing([], { isFree: true }), null, t)).toEqual(['Free']);
    const zero = pricing([{ ...none, chargingKind: null, pricePerKwh: '0', taxRate: '0.19' }], {
      isFree: true,
    });
    expect(listPriceLines(zero, 'gross', t)).toEqual(['Free']);
    // No price set, a server without the field, and the price display still loading.
    expect(listPriceLines(null, 'net', t)).toEqual([]);
    expect(listPriceLines(undefined, 'net', t)).toEqual([]);
    expect(listPriceLines(pricing([{ ...none, chargingKind: null }]), null, t)).toEqual([]);
  });
});

describe('the price in force of a session', () => {
  it('is shown with or without tax, and left out when the server names none', () => {
    const price = { ...none, pricePerKwh: '0.476', taxRate: '0.19', taxBasis: 'gross' };
    expect(currentPriceLine(price, 'EUR', 'gross', t)).toBe('€0.476/\u2060kWh incl. tax');
    expect(currentPriceLine(price, 'EUR', 'net', t)).toBe('€0.40/\u2060kWh plus tax');
    expect(currentPriceLine(undefined, 'EUR', 'net', t)).toBeNull();
    expect(currentPriceLine(null, 'EUR', 'net', t)).toBeNull();
  });
});
