// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The ui barrel pulls in reanimated (no native worklets under jest). Load only
// the primitives this component renders.
jest.mock('@/components/ui', () => ({
  Text: jest.requireActual('@/components/ui/Text').Text,
}));

import React from 'react';
import { render } from '@testing-library/react-native';
import { initTestI18n } from '@/test-utils/i18n';
import { SessionCostRows } from '@/components/SessionCostRows';

// A 12.34 EUR session cost that contains 1.97 tax at 19%, as the API splits it.
const SPLIT = { netCents: 1037, taxCents: 197, taxRate: '0.19' };

beforeAll(async () => {
  await initTestI18n();
});

describe('SessionCostRows', () => {
  it('gross: shows the total and the tax it contains', async () => {
    const { getByText, queryByTestId } = await render(
      <SessionCostRows
        costCents={1234}
        currency="EUR"
        isActive={false}
        {...SPLIT}
        priceDisplay="gross"
      />,
    );
    expect(getByText('Total cost (incl. tax)')).toBeTruthy();
    expect(getByText('€12.34')).toBeTruthy();
    expect(getByText('Tax included (19%)')).toBeTruthy();
    expect(getByText('€1.97')).toBeTruthy();
    expect(queryByTestId('session-net-cost')).toBeNull();
  });

  it('net: shows the net amount, the tax, and the total', async () => {
    const { getByText } = await render(
      <SessionCostRows
        costCents={1234}
        currency="EUR"
        isActive={false}
        {...SPLIT}
        priceDisplay="net"
      />,
    );
    expect(getByText('Net amount (before tax)')).toBeTruthy();
    expect(getByText('€10.37')).toBeTruthy();
    expect(getByText('Tax (19%)')).toBeTruthy();
    expect(getByText('€1.97')).toBeTruthy();
    expect(getByText('Total cost (incl. tax)')).toBeTruthy();
    expect(getByText('€12.34')).toBeTruthy();
  });

  it('gives each amount a value testID, so a test reads it without the label', async () => {
    const { getByTestId } = await render(
      <SessionCostRows
        costCents={1234}
        currency="EUR"
        isActive={false}
        {...SPLIT}
        priceDisplay="net"
      />,
    );
    expect(getByTestId('session-cost-value')).toHaveTextContent('€12.34');
    expect(getByTestId('session-net-cost-value')).toHaveTextContent('€10.37');
    expect(getByTestId('session-tax-value')).toHaveTextContent('€1.97');
  });

  it('labels a running session cost', async () => {
    const { getByText } = await render(
      <SessionCostRows costCents={1234} currency="EUR" isActive {...SPLIT} priceDisplay="gross" />,
    );
    expect(getByText('Cost (incl. tax)')).toBeTruthy();
  });

  // Tariffs with different tax rates applied: the API returns no rate.
  const MIXED = { netCents: 1000, taxCents: 130, taxRate: null };

  it('gross: shows no percent for mixed tax rates', async () => {
    const { getByText } = await render(
      <SessionCostRows
        costCents={1130}
        currency="EUR"
        isActive={false}
        {...MIXED}
        priceDisplay="gross"
      />,
    );
    expect(getByText('Tax included')).toBeTruthy();
  });

  it('net: shows no percent for mixed tax rates', async () => {
    const { getByText } = await render(
      <SessionCostRows
        costCents={1130}
        currency="EUR"
        isActive={false}
        {...MIXED}
        priceDisplay="net"
      />,
    );
    expect(getByText('Tax')).toBeTruthy();
  });

  it('shows only the total without a tax split', async () => {
    const { getByText, queryByTestId } = await render(
      <SessionCostRows
        costCents={1234}
        currency="EUR"
        isActive={false}
        netCents={null}
        taxCents={null}
        taxRate={null}
        priceDisplay="net"
      />,
    );
    expect(getByText('Total cost')).toBeTruthy();
    expect(getByText('€12.34')).toBeTruthy();
    expect(queryByTestId('session-tax')).toBeNull();
    expect(queryByTestId('session-net-cost')).toBeNull();
  });

  it('waits with the tax rows while the price display is loading', async () => {
    const { getByText, queryByTestId } = await render(
      <SessionCostRows costCents={1234} currency="EUR" isActive {...SPLIT} priceDisplay={null} />,
    );
    expect(getByText('Cost (incl. tax)')).toBeTruthy();
    expect(queryByTestId('session-tax')).toBeNull();
  });

  it('names what the cost is made of, but not a cost of energy alone', async () => {
    const props = {
      costCents: 767,
      currency: 'USD',
      isActive: false,
      netCents: null,
      taxCents: null,
      taxRate: null,
      priceDisplay: 'gross',
    } as const;
    const { getByText, getByTestId, queryByTestId, rerender } = await render(
      <SessionCostRows
        {...props}
        costLines={[
          { part: 'energy', grossCents: 408 },
          { part: 'reservation', grossCents: 8 },
        ]}
      />,
    );
    expect(getByText('Energy (incl. tax)')).toBeTruthy();
    expect(getByTestId('session-cost-reservation-value')).toHaveTextContent('$0.08');
    await rerender(
      <SessionCostRows {...props} costLines={[{ part: 'energy', grossCents: 767 }]} />,
    );
    expect(queryByTestId('session-cost-energy')).toBeNull();
  });
});
