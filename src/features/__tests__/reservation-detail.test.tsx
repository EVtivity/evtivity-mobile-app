// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The reservation screen says what a cancel costs as the server decides it.

const mockReservation: { current: Record<string, unknown> } = { current: {} };
const mockWindow = { current: 0 };
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'rsv_1' }),
}));
jest.mock('@/components/icons', () => new Proxy({ __esModule: true }, { get: () => () => null }));
jest.mock(
  '@/components/ui',
  () => jest.requireActual<typeof import('@/test-utils/ui-mock')>('@/test-utils/ui-mock').uiMock,
);
jest.mock('@/features/app-info', () => ({
  useFeatures: () => ({
    data: { currency: 'USD', reservationCancellationWindowMinutes: mockWindow.current },
  }),
}));
jest.mock('@/features/useReservationCancel', () => ({
  useReservationCancel: () => ({ cancel: jest.fn(), cancellingId: null }),
}));
jest.mock('@/features/reservations', () => ({
  CANCELLABLE_RESERVATION_STATUSES: new Set(['scheduled', 'active']),
  useReservation: () => ({ isLoading: false, data: mockReservation.current }),
}));

import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { initTestI18n } from '@/test-utils/i18n';
import { FIRST_RENDER_TIMEOUT_MS } from '@/test-utils/timeouts';
import ReservationDetailScreen from '../../../app/(tabs)/reservations/[id]';

beforeAll(async () => {
  await initTestI18n();
}, FIRST_RENDER_TIMEOUT_MS);

const FEE = { grossCents: 756, taxRate: 0 };

async function open(over: Record<string, unknown>, windowMinutes: number): Promise<void> {
  mockWindow.current = windowMinutes;
  mockReservation.current = {
    id: 'rsv_1',
    stationOcppId: 'CS-1',
    status: 'active',
    startsAt: null,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    cancellationFee: FEE,
    ...over,
  };
  await render(<ReservationDetailScreen />);
}

it('names the fee of now although the app still holds the setting without one', async () => {
  await open({ cancellationFeeNow: { ...FEE, currency: 'USD' } }, 0);
  expect(screen.getByText('Cancelling now costs $7.56.')).toBeTruthy();
  expect(screen.queryByText('Cancelling is free.')).toBeNull();
});

it('says free with the time limit when the server says free', async () => {
  await open({ cancellationFeeNow: { grossCents: 0, taxRate: 0, currency: 'USD' } }, 60);
  expect(screen.getByText('Cancelling is free.')).toBeTruthy();
  expect(
    screen.getByText(
      'If you cancel less than 1 hour before the start, a cancellation fee of $7.56 is charged.',
    ),
  ).toBeTruthy();
});

it('says until when it is free', async () => {
  const startsAt = new Date(Date.now() + 5 * 3_600_000).toISOString();
  await open({ startsAt, cancellationFeeNow: { grossCents: 0, taxRate: 0, currency: 'USD' } }, 60);
  expect(screen.getByText(/^Cancelling is free until/)).toBeTruthy();
  expect(screen.queryByText('Cancelling is free.')).toBeNull();
});

it('states the rule alone on an older server', async () => {
  await open({}, 60);
  expect(screen.queryByText('Cancelling is free.')).toBeNull();
  expect(screen.getByText(/^If you cancel less than/)).toBeTruthy();
});

it('says why the reservation was cancelled, and nothing for the own cancel', async () => {
  await open({ status: 'cancelled', cancelCause: 'port_in_use' }, 0);
  expect(screen.getByText(/^A car was already plugged in at your port/)).toBeTruthy();
  await screen.unmount();
  await open({ status: 'cancelled', cancelCause: null }, 0);
  expect(screen.queryByTestId('reservation-cancel-cause')).toBeNull();
});

it.each(['not_available', 'a_cause_of_tomorrow'])(
  'gives a neutral reason for %s',
  async (cause) => {
    await open({ status: 'cancelled', cancelCause: cause }, 0);
    expect(screen.getByText('The charger was not available. Nothing was charged.')).toBeTruthy();
  },
);
