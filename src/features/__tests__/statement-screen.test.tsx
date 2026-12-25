// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The monthly statement names what is not in its total, as in the portal.

const mockStatement: { current: unknown } = { current: undefined };
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useLocalSearchParams: () => ({ month: '2026-01' }),
}));
jest.mock('@/components/icons', () => new Proxy({ __esModule: true }, { get: () => () => null }));
jest.mock('@/components/ui', () => {
  const { uiMock } =
    jest.requireActual<typeof import('@/test-utils/ui-mock')>('@/test-utils/ui-mock');
  return { ...uiMock, ScreenBackground: uiMock.Screen };
});
jest.mock('@/features/sessions', () => ({
  useMonthlyStatement: () => ({
    data: mockStatement.current,
    isLoading: false,
    refetch: jest.fn(),
  }),
}));

import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { initTestI18n } from '@/test-utils/i18n';
import { FIRST_RENDER_TIMEOUT_MS } from '@/test-utils/timeouts';
import StatementScreen from '../../../app/(tabs)/statement';

const session = (id: string, more: Record<string, unknown>) => ({
  id,
  startedAt: '2026-01-02T10:00:00Z',
  endedAt: '2026-01-02T11:00:00Z',
  energyDeliveredWh: 1000,
  co2AvoidedKg: null,
  finalCostCents: 500,
  currency: 'EUR',
  taxCents: null,
  siteName: 'Depot',
  siteCity: null,
  ...more,
});
const totals = {
  totalCostCents: 500,
  currency: 'EUR',
  totalEnergyWh: 3000,
  totalCo2AvoidedKg: 0,
  sessionCount: 3,
};

beforeAll(async () => {
  await initTestI18n();
}, FIRST_RENDER_TIMEOUT_MS);

it('names the fleet instead of a cost the driver does not pay, and the sessions left out', async () => {
  mockStatement.current = {
    month: '2026-01',
    sessions: [
      session('ses_1', {}),
      session('ses_2', {
        accountBilling: { state: 'invoiced', fleetName: 'Acme', invoicedTo: 'fleet' },
      }),
      session('ses_3', {
        accountBilling: { state: 'invoiced', fleetName: 'Acme', invoicedTo: 'member' },
      }),
    ],
    totals: { ...totals, otherCurrencySessionCount: 2 },
  };
  await render(<StatementScreen />);
  expect(screen.getByTestId('statement-row-ses_1')).toHaveTextContent(/€5\.00/);
  expect(screen.getByTestId('statement-row-ses_2')).toHaveTextContent(/Billed to Acme/);
  expect(screen.getByTestId('statement-row-ses_2')).not.toHaveTextContent(/€/);
  expect(screen.getByTestId('statement-row-ses_3')).toHaveTextContent(/€5\.00/);
  expect(screen.getByTestId('statement-other-currency')).toHaveTextContent(
    '2 sessions billed in an earlier currency are not included in the total (EUR).',
  );
});

it('says nothing of it on an older server', async () => {
  mockStatement.current = { month: '2026-01', sessions: [session('ses_1', {})], totals };
  await render(<StatementScreen />);
  expect(screen.queryByTestId('statement-other-currency')).toBeNull();
});

it('takes a refund off what the driver paid', async () => {
  mockStatement.current = {
    month: '2026-01',
    sessions: [
      session('ses_1', { payment: { status: 'partially_refunded', refundedCents: 300 } }),
      session('ses_2', { payment: { status: 'captured', refundedCents: 0 } }),
    ],
    totals: { ...totals, totalCostCents: 1000, refundedCents: 300, totalChargedCents: 700 },
  };
  await render(<StatementScreen />);
  expect(screen.getByTestId('statement-row-ses_1')).toHaveTextContent(/Refunded: €3\.00/);
  expect(screen.getByTestId('statement-row-ses_2')).not.toHaveTextContent(/Refunded/);
  expect(screen.getByText('-€3.00')).toBeTruthy();
  expect(screen.getByText('€7.00')).toBeTruthy();
});
