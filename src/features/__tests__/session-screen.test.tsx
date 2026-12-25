// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The session screen: why a session stands and what that costs, the price in
// force, free and not charged, and how long a stop is waited for.

const mockData: { current: Record<string, unknown> } = { current: {} };
const mockReservations = { current: true };
const mockStop = jest.fn();
const READ_AT = Date.parse('2026-01-01T11:00:00Z');

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'ses_1' }),
  Redirect: () => null,
}));
jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: { View: RN.View },
    Easing: { inOut: () => undefined, ease: undefined },
    useAnimatedStyle: () => ({}),
    useSharedValue: () => ({ get: () => 1, set: () => undefined }),
    withRepeat: () => 1,
    withTiming: () => 1,
  };
});
jest.mock('@/components/icons', () => new Proxy({ __esModule: true }, { get: () => () => null }));
jest.mock('@/components/ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  const { uiMock } =
    jest.requireActual<typeof import('@/test-utils/ui-mock')>('@/test-utils/ui-mock');
  const Titled = ({ title }: { title: string }): React.JSX.Element =>
    React.createElement(RN.Text, null, title);
  return {
    ...uiMock,
    ListRow: Titled,
    Metric: ({ label, value }: { label: string; value?: string }) =>
      React.createElement(RN.Text, null, `${label}: ${value ?? ''}`),
  };
});
jest.mock('@/components/charts/SessionCharts', () => ({ SessionCharts: () => null }));
jest.mock('@/components/SessionVehicleIdCard', () => ({ SessionVehicleIdCard: () => null }));
jest.mock('@/features/price-display', () => ({ usePriceDisplay: () => 'gross' }));
jest.mock('@/features/app-info', () => ({
  useSupportEnabled: () => false,
  useFeatures: () => ({ data: { reservationEnabled: mockReservations.current } }),
}));
jest.mock('@/features/account', () => ({ useVehicles: () => ({ data: [] }) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => 'km' }));
jest.mock('@/lib/haptics', () => ({ notifyError: jest.fn() }));
jest.mock('@/lib/use-charging-point-path', () => ({ useChargingPointPath: () => () => '' }));
jest.mock('@/features/sessions', () => ({
  STOP_SAFETY_TIMEOUT_MS:
    jest.requireActual<typeof import('@/features/sessions')>('@/features/sessions')
      .STOP_SAFETY_TIMEOUT_MS,
  useSession: () => ({ data: mockData.current, dataUpdatedAt: mockReadAt() }),
  useStopSession: () => ({ mutate: mockStop, isPending: false }),
  useSetSessionVehicle: () => ({ mutate: jest.fn() }),
  useSessionPowerHistory: () => ({ data: [] }),
  useSessionEnergyHistory: () => ({ data: [] }),
}));
// Read when the screen renders, after this file has run.
function mockReadAt(): number {
  return READ_AT;
}

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import en from '@/lib/i18n/en.json';
import { initTestI18n } from '@/test-utils/i18n';
import { toastShow } from '@/test-utils/ui-mock';
import { FIRST_RENDER_TIMEOUT_MS } from '@/test-utils/timeouts';
import SessionScreen from '../../../app/(tabs)/session/[id]';

const detail = en.charge.detail;

async function open(session: Record<string, unknown>): Promise<void> {
  mockData.current = {
    id: 'ses_1',
    status: 'active',
    currency: 'EUR',
    startedAt: '2026-01-01T10:00:00Z',
    endedAt: null,
    energyDeliveredWh: 1000,
    currentCostCents: 50,
    finalCostCents: null,
    netCents: null,
    taxCents: null,
    taxRate: null,
    payment: null,
    reservationId: null,
    ...session,
  };
  await render(<SessionScreen />);
}

beforeAll(async () => {
  await initTestI18n();
}, FIRST_RENDER_TIMEOUT_MS);
beforeEach(() => {
  jest.clearAllMocks();
  mockReservations.current = true;
});

it('says when the idle fee starts, and since when it counts', async () => {
  await open({ idleFeeStartsAt: '2026-01-01T11:10:00Z' });
  expect(screen.getByTestId('session-idle-fee-note')).toHaveTextContent(/The idle fee starts at/);
  await screen.unmount();
  await open({ idleFeeStartsAt: '2026-01-01T10:50:00Z' });
  expect(screen.getByTestId('session-idle-fee-note')).toHaveTextContent(/has been counting since/);
});

it('says which limit paused or ended the session, and nothing on an older server', async () => {
  await open({ limitReached: 'energy' });
  expect(screen.getByText(detail.limitReached.energy)).toBeTruthy();
  await screen.unmount();
  await open({ status: 'completed', endedAt: '2026-01-01T11:00:00Z', limitReached: 'cost' });
  expect(screen.getByText(detail.limitEnded.cost)).toBeTruthy();
  await screen.unmount();
  await open({});
  expect(screen.queryByTestId('session-limit-note')).toBeNull();
  expect(screen.queryByTestId('session-idle-fee-note')).toBeNull();
  expect(screen.queryByTestId('session-current-price')).toBeNull();
});

it('shows the price in force while it charges, and not after', async () => {
  const currentPrice = {
    pricePerKwh: '0.40',
    pricePerMinute: null,
    pricePerSession: null,
    idleFeePricePerMinute: null,
    taxRate: '0.19',
    taxBasis: 'net',
  };
  await open({ currentPrice });
  expect(screen.getByTestId('session-current-price-value')).toHaveTextContent(
    '€0.476/\u2060kWh incl. tax',
  );
  await screen.unmount();
  await open({ status: 'completed', finalCostCents: 50, currentPrice });
  expect(screen.queryByTestId('session-current-price')).toBeNull();
});

it.each([
  [{ currentCostCents: 0, isFree: true }, 'Free'],
  [{ currentCostCents: 0, isFree: false }, '€0.00'],
  [{ currentCostCents: 0 }, '€0.00'],
  // A session without a tariff.
  [{ currentCostCents: null, isFree: true }, 'Free'],
  [{ status: 'faulted', currentCostCents: null }, 'Not Charged'],
])('words the cost of %j as %s', async (session, text) => {
  await open(session);
  expect(screen.getByTestId('session-cost-value')).toHaveTextContent(text);
});

it('links to the reservation only while reservations are on', async () => {
  await open({ reservationId: 'rsv_1' });
  expect(screen.getByText(detail.reservation)).toBeTruthy();
  await screen.unmount();
  mockReservations.current = false;
  await open({ reservationId: 'rsv_1' });
  expect(screen.queryByText(detail.reservation)).toBeNull();
});

it('waits for a stop longer than the server waits for the charger', async () => {
  jest.useFakeTimers();
  try {
    await open({});
    await fireEvent.press(screen.getByText(en.charge.stop));
    expect(mockStop).toHaveBeenCalledTimes(1);
    await act(() => jest.advanceTimersByTimeAsync(40_000));
    expect(toastShow).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTimeAsync(11_000));
    expect(toastShow).toHaveBeenCalledWith(en.charge.stopTimeout, 'error');
  } finally {
    jest.useRealTimers();
  }
});

it.each([
  [{ pausedBy: 'charger' }, 'Paused by the Charger', detail.pausedByCharger],
  [
    { pausedBy: 'charger', limitReached: 'cost' },
    'Paused by the Charger',
    detail.limitReached.cost,
  ],
  [{ pausedBy: 'vehicle', idleStartedAt: '2026-01-01T10:30:00Z' }, 'Idle', null],
  // The limit was raised and the car charges again.
  [{ pausedBy: null, limitReached: 'cost' }, 'Charging', null],
])('shows a paused session as paused: %j', async (session, label, note) => {
  await open(session);
  expect(screen.getByText(label)).toBeTruthy();
  const notes = ['session-paused-note', 'session-limit-note'].flatMap((id) =>
    screen.queryByTestId(id) != null ? [screen.getByTestId(id)] : [],
  );
  expect(notes).toHaveLength(note != null ? 1 : 0);
  if (note != null) expect(notes[0]).toHaveTextContent(note);
});

it('names the refunded amount, and nothing without a refund', async () => {
  const payment = {
    id: 1,
    status: 'partially_refunded',
    currency: 'EUR',
    preAuthAmountCents: 5000,
    capturedAmountCents: 963,
    refundedAmountCents: 300,
  };
  await open({ status: 'completed', finalCostCents: 963, payment });
  expect(screen.getByTestId('session-payment-refunded-value')).toHaveTextContent('€3.00');
  await screen.unmount();
  await open({
    status: 'completed',
    finalCostCents: 963,
    payment: { ...payment, status: 'captured', refundedAmountCents: 0 },
  });
  expect(screen.queryByTestId('session-payment-refunded')).toBeNull();
});

it('names the fleet for a session a limit of the fleet ended', async () => {
  await open({ status: 'faulted', stoppedReason: 'UsageLimit', finalCostCents: 0 });
  expect(screen.getByTestId('session-end-reason-value')).toHaveTextContent(
    en.sessionEndReason.fleet_limit,
  );
});

it('waits for nothing once the driver signed out, which empties the session', async () => {
  jest.useFakeTimers();
  try {
    await open({});
    await fireEvent.press(screen.getByText(en.charge.stop));
    mockData.current = undefined as never;
    await screen.rerender(<SessionScreen />);
    await act(() => jest.advanceTimersByTimeAsync(60_000));
    expect(toastShow).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});
