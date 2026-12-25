// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The ui barrel pulls in reanimated (no native worklets under jest). Load only
// the primitives this component renders.
jest.mock('@/components/icons', () => ({
  ChevronDown: () => null,
  ChevronRight: () => null,
  Clock: () => null,
}));
jest.mock('@/components/ui', () => ({
  Card: jest.requireActual('@/components/ui/Card').Card,
  Text: jest.requireActual('@/components/ui/Text').Text,
}));

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { initTestI18n } from '@/test-utils/i18n';
import { PricingCard } from '@/components/PricingCard';
import type { PricingInfo } from '@/features/charge';

const PRICING: PricingInfo = {
  currency: 'EUR',
  pricePerKwh: '0.2152',
  pricePerMinute: null,
  pricePerSession: '1.00',
  idleFeePricePerMinute: '0',
  taxRate: '0.19',
  isFreeVend: false,
};

beforeAll(async () => {
  await initTestI18n();
});

const NO_PRICE = {
  pricePerKwh: null,
  pricePerMinute: null,
  pricePerSession: null,
  idleFeePricePerMinute: null,
};

/** The amount shown for a part, null when the part is not named. */
const price = (part: string): string | null =>
  (screen.queryByTestId(`price-${part}`)?.props.children as string | undefined) ?? null;

describe('PricingCard', () => {
  it('names every part of the tariff, the prices of other times, the time zone and the hold', async () => {
    await render(
      <PricingCard
        pricing={{
          ...PRICING,
          pricePerMinute: '0.05',
          idleFeePricePerMinute: '0.10',
          reservationFeePerMinute: '0.02',
          idleGraceMinutes: 30,
          priceChangesDuringSession: false,
          timezone: 'Europe/Berlin',
          restrictions: { timeRange: { startTime: '01:45', endTime: '05:00' } },
          otherPrices: [
            {
              ...PRICING,
              pricePerKwh: '0.40',
              pricePerSession: null,
              idleFeePricePerMinute: '0.10',
              restrictions: { daysOfWeek: [6, 0] },
              chargingKind: 'dc',
            },
            { ...PRICING, pricePerKwh: '0.30', restrictions: null, chargingKind: null },
          ],
        }}
        priceDisplay="net"
        showReservationFee
        holdCents={5000}
      />,
    );
    const texts = [
      'Prices',
      '1:45 AM–5:00 AM',
      'Energy',
      '€0.2152/\u2060kWh',
      'Charging time',
      '€0.05/\u2060min',
      'Start fee',
      '€0.10/\u2060min',
      'Reservation fee',
      '€0.02/\u2060min',
      'Show all prices (2 more periods)',
      'The price at the start applies to the whole session.',
      'Times are local time in Berlin',
      '€50.00 is held on your credit card at the start. You pay the prices shown, the rest is released.',
    ];
    for (const text of texts) expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    // The other periods, one line each, are closed at first.
    expect(screen.queryByText('All other times')).toBeNull();
    await fireEvent.press(screen.getByTestId('pricing-show-all'));
    expect(screen.getByText('DC, Sat, Sun all day')).toBeTruthy();
    expect(screen.getByText('€0.40/\u2060kWh, idle €0.10/\u2060min')).toBeTruthy();
    expect(screen.getByText('All other times')).toBeTruthy();
    expect(screen.getByText('Show fewer prices')).toBeTruthy();
    // Each explanation stands once, under the first price it explains.
    expect(
      screen.getAllByText(
        'Starts 30 minutes after charging has ended while the car stays plugged in. The price for the charging time goes on for these minutes.',
      ),
    ).toHaveLength(1);
    expect(screen.getAllByText('Once per session.')).toHaveLength(1);
  });

  it('shows what follows and the energy steps at once, and counts only the rest', async () => {
    const card = (pricePerKwh: string): React.JSX.Element => (
      <PricingCard
        pricing={{
          ...PRICING,
          pricePerKwh,
          timezone: 'America/New_York',
          nextPrices: [
            {
              ...PRICING,
              pricePerKwh: '0.65',
              reservationFeePerMinute: '0.02',
              chargingKind: null,
              startsAt: '2026-12-24T22:00:00Z',
            },
          ],
          otherPrices: [
            {
              ...PRICING,
              pricePerKwh: '0.65',
              restrictions: { timeRange: { startTime: '17:00', endTime: '21:00' } },
              chargingKind: null,
              isNext: true,
            },
            {
              ...PRICING,
              pricePerKwh: '0.75',
              pricePerSession: null,
              restrictions: { energyThresholdKwh: 100 },
              chargingKind: null,
            },
            {
              ...PRICING,
              restrictions: { daysOfWeek: [1, 2, 3, 4, 5] },
              chargingKind: null,
            },
          ],
        }}
        priceDisplay="net"
        showReservationFee
      />
    );
    await render(card('0.50'));
    expect(screen.getByText('From 5:00 PM')).toBeTruthy();
    expect(
      screen.getByText('€0.65/\u2060kWh, start €1.00, reservation €0.02/\u2060min'),
    ).toBeTruthy();
    expect(screen.getByText('Above 100 kWh')).toBeTruthy();
    expect(screen.getByText('€0.75/\u2060kWh')).toBeTruthy();
    expect(screen.getByText('Times are local time in New York')).toBeTruthy();
    expect(screen.getByText('Show all prices (1 more period)')).toBeTruthy();

    // What the driver opened stays open when the prices are read again.
    await fireEvent.press(screen.getByTestId('pricing-show-all'));
    await screen.rerender(card('0.55'));
    expect(screen.getByText('€0.55/\u2060kWh')).toBeTruthy();
    expect(screen.getByText('Mon–Fri all day')).toBeTruthy();
  });

  it('says that the price can change while the session charges', async () => {
    await render(
      <PricingCard pricing={{ ...PRICING, priceChangesDuringSession: true }} priceDisplay="net" />,
    );
    expect(screen.getByTestId('pricing-changes')).toBeTruthy();
    expect(screen.queryByTestId('pricing-fixed')).toBeNull();
  });

  it('claims nothing an older server does not send', async () => {
    await render(
      <PricingCard
        pricing={{ ...PRICING, idleFeePricePerMinute: '0.10' }}
        priceDisplay="net"
        showReservationFee
      />,
    );
    expect(price('idle')).toBe('€0.10/\u2060min');
    expect(screen.queryByText(/while the car stays plugged in/)).toBeNull();
    for (const id of ['pricing-fixed', 'pricing-changes', 'pricing-hold', 'pricing-other-times']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(price('reservation')).toBeNull();
  });

  it('says that charging is free when only fees around it cost money', async () => {
    await render(
      <PricingCard
        pricing={{ ...PRICING, ...NO_PRICE, reservationFeePerMinute: '0.02' }}
        priceDisplay="net"
        showReservationFee
      />,
    );
    expect(price('charging')).toBe('Free');
    expect(price('reservation')).toBe('€0.02/\u2060min');
  });

  it('shows net prices and says tax is added on top', async () => {
    const { getByText } = await render(<PricingCard pricing={PRICING} priceDisplay="net" />);
    expect([price('energy'), price('session')]).toEqual(['€0.2152/\u2060kWh', '€1.00']);
    expect(getByText('Prices exclude 19% tax, which is added to the amount charged')).toBeTruthy();
  });

  it('shows gross prices with the tax rate added', async () => {
    const { getByText } = await render(<PricingCard pricing={PRICING} priceDisplay="gross" />);
    expect([price('energy'), price('session')]).toEqual(['€0.2561/\u2060kWh', '€1.19']);
    expect(getByText('Prices include 19% tax')).toBeTruthy();
  });

  it('shows no tax note without a tax rate', async () => {
    const { queryByTestId } = await render(
      <PricingCard pricing={{ ...PRICING, taxRate: null }} priceDisplay="gross" />,
    );
    expect([price('energy'), price('session')]).toEqual(['€0.2152/\u2060kWh', '€1.00']);
    expect(queryByTestId('pricing-tax-note')).toBeNull();
  });

  it('formats a fractional tax rate without trailing zeros', async () => {
    const { getByText } = await render(
      <PricingCard pricing={{ ...PRICING, taxRate: '0.075' }} priceDisplay="gross" />,
    );
    expect(getByText('Prices include 7.5% tax')).toBeTruthy();
  });

  it('shows free charging for free vend', async () => {
    const { getByText, queryByTestId } = await render(
      <PricingCard pricing={{ ...PRICING, isFreeVend: true }} priceDisplay="net" />,
    );
    expect(getByText('Free charging at this site')).toBeTruthy();
    expect(queryByTestId('pricing-tax-note')).toBeNull();
  });

  it('shows free charging for a tariff without prices', async () => {
    const { getByText, queryByTestId } = await render(
      <PricingCard
        pricing={{
          ...PRICING,
          pricePerKwh: null,
          pricePerSession: '0.00',
          idleFeePricePerMinute: null,
        }}
        priceDisplay="net"
      />,
    );
    expect(getByText('Free')).toBeTruthy();
    expect(queryByTestId('pricing-tax-note')).toBeNull();
  });

  it('shows the AC and DC prices side by side when they differ', async () => {
    const { getByTestId } = await render(
      <PricingCard
        pricing={{
          ...PRICING,
          taxRate: null,
          byChargingKind: [
            {
              chargingKind: 'ac',
              pricePerKwh: '0.30',
              pricePerMinute: null,
              pricePerSession: null,
              idleFeePricePerMinute: null,
              taxRate: null,
            },
            {
              chargingKind: 'dc',
              pricePerKwh: '0.60',
              pricePerMinute: null,
              pricePerSession: null,
              idleFeePricePerMinute: null,
              taxRate: null,
            },
          ],
        }}
        priceDisplay="net"
      />,
    );
    expect(getByTestId('pricing-ac')).toHaveTextContent(/^AC.*€0\.30\/\u2060kWh/);
    expect(getByTestId('pricing-dc')).toHaveTextContent(/^DC.*€0\.60\/\u2060kWh/);
  });

  it.each([
    [2, ['pricing-dc', 'pricing-ac']],
    [1, ['pricing-ac', 'pricing-dc']],
    // A port with both kinds, an older server, and no port yet.
    [3, ['pricing-ac', 'pricing-dc']],
    [null, ['pricing-ac', 'pricing-dc']],
  ])('puts the prices of the chosen port %p first', async (evseId, order) => {
    const none = {
      pricePerMinute: null,
      pricePerSession: null,
      idleFeePricePerMinute: null,
      taxRate: null,
    };
    const { getAllByTestId } = await render(
      <PricingCard
        pricing={{
          ...PRICING,
          byChargingKind: [
            { ...none, chargingKind: 'ac', pricePerKwh: '0.30' },
            { ...none, chargingKind: 'dc', pricePerKwh: '0.60' },
          ],
          evseFree: [
            { evseId: 1, free: false, chargingKind: 'ac' },
            { evseId: 2, free: false, chargingKind: 'dc' },
            { evseId: 3, free: false, chargingKind: null },
          ],
        }}
        priceDisplay="net"
        evseId={evseId}
      />,
    );
    expect(getAllByTestId(/^pricing-(ac|dc)$/).map((b) => b.props.testID as string)).toEqual(order);
  });

  it('shows a gross price net by taking the tax out (tax basis gross)', async () => {
    const { getByText } = await render(
      <PricingCard
        pricing={{ ...PRICING, pricePerKwh: '0.357', pricePerSession: null, taxBasis: 'gross' }}
        priceDisplay="net"
      />,
    );
    expect(getByText('€0.30/\u2060kWh')).toBeTruthy();
  });

  it('lists each kind with its session and idle fee and its own tax when the rates differ', async () => {
    const { getByTestId, queryByTestId } = await render(
      <PricingCard
        pricing={{
          ...PRICING,
          byChargingKind: [
            {
              chargingKind: 'ac',
              pricePerKwh: '0.30',
              pricePerMinute: null,
              pricePerSession: '1.00',
              idleFeePricePerMinute: null,
              taxRate: '0.19',
            },
            {
              chargingKind: 'dc',
              pricePerKwh: '0.60',
              pricePerMinute: null,
              pricePerSession: null,
              idleFeePricePerMinute: '0.10',
              taxRate: '0.07',
            },
          ],
        }}
        priceDisplay="net"
      />,
    );
    expect(getByTestId('pricing-ac')).toHaveTextContent(/€0\.30\/\u2060kWh.*€1\.00/);
    expect(getByTestId('pricing-dc')).toHaveTextContent(/€0\.60\/\u2060kWh.*€0\.10\/\u2060min/);
    expect(getByTestId('pricing-tax-note-ac')).toBeTruthy();
    expect(getByTestId('pricing-tax-note-dc')).toBeTruthy();
    expect(queryByTestId('pricing-tax-note')).toBeNull();
  });

  it('is not free when only the Both tariff is free and a kind charges', async () => {
    const { getByTestId } = await render(
      <PricingCard
        pricing={{
          ...PRICING,
          pricePerKwh: '0',
          pricePerSession: null,
          byChargingKind: [
            {
              chargingKind: 'ac',
              pricePerKwh: '0',
              pricePerMinute: null,
              pricePerSession: null,
              idleFeePricePerMinute: null,
              taxRate: '0.19',
            },
            {
              chargingKind: 'dc',
              pricePerKwh: '0.60',
              pricePerMinute: null,
              pricePerSession: null,
              idleFeePricePerMinute: null,
              taxRate: '0.19',
            },
          ],
        }}
        priceDisplay="net"
      />,
    );
    expect(getByTestId('pricing-ac')).toHaveTextContent(/Free/);
    expect(getByTestId('pricing-dc')).toHaveTextContent(/€0\.60\/\u2060kWh/);
  });

  it('shows the current limit of an AC station and names AC at a mixed one', async () => {
    const ac = await render(
      <PricingCard
        pricing={{ ...PRICING, maxCurrentA: 16, chargingKind: 'ac' }}
        priceDisplay="net"
      />,
    );
    expect(ac.getByTestId('pricing-current-limit').props.children).toBe('Max 16 A per phase');
    const mixed = await render(
      <PricingCard
        pricing={{ ...PRICING, maxCurrentA: 6.5, chargingKind: null }}
        priceDisplay="net"
      />,
    );
    expect(mixed.getByTestId('pricing-current-limit').props.children).toBe(
      'AC charging: max 6.5 A per phase',
    );
  });

  it('shows no current limit without one, and each kind its own', async () => {
    const none = await render(<PricingCard pricing={PRICING} priceDisplay="net" />);
    expect(none.queryByTestId('pricing-current-limit')).toBeNull();
    const kinds = await render(
      <PricingCard
        pricing={{
          ...PRICING,
          maxCurrentA: 16,
          byChargingKind: [
            { ...PRICING, chargingKind: 'ac', maxCurrentA: 16 },
            { ...PRICING, chargingKind: 'dc', pricePerKwh: '0.5', maxCurrentA: null },
          ],
        }}
        priceDisplay="net"
      />,
    );
    expect(kinds.getByTestId('pricing-current-limit-ac').props.children).toBe('Max 16 A per phase');
    expect(kinds.queryByTestId('pricing-current-limit-dc')).toBeNull();
    expect(kinds.queryByTestId('pricing-current-limit')).toBeNull();
  });
});
