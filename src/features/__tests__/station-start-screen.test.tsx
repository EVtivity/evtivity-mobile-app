// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// What the charger screen offers and says around a start: a start whose answer
// was lost, a port that is in use, the driver's own session, a missing credit
// card, a charger out of service and the opening hours.

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockMutate = jest.fn();
const mockSessions: { current: Record<string, unknown> } = { current: {} };
const mockStation: { current: Record<string, unknown> } = { current: {} };
const mockCards: { current: unknown[] | undefined } = { current: undefined };
const mockEvseFree: { current: boolean | null } = { current: false };
const mockStarting = { current: false };

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ stationId: 'CS-1', evseId: '1' }),
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));
jest.mock('@/components/icons', () => new Proxy({ __esModule: true }, { get: () => () => null }));
jest.mock(
  '@/components/ui',
  () => jest.requireActual<typeof import('@/test-utils/ui-mock')>('@/test-utils/ui-mock').uiMock,
);
jest.mock('@/components/ConnectorTile', () => ({ ConnectorTile: () => null }));
jest.mock('@/components/PricingCard', () => ({ PricingCard: () => null }));
jest.mock('@/features/charge', () => {
  class StartNotConfirmedError extends Error {}
  class StartUncheckedError extends Error {}
  return {
    StartNotConfirmedError,
    StartUncheckedError,
    useStation: () => ({ isLoading: false, dataUpdatedAt: 100, data: mockStation.current }),
    usePricing: () => ({ data: { currency: 'EUR' }, error: null }),
    evseIsFree: () => mockEvseFree.current,
    useStartCharging: () => ({ mutate: mockMutate, isPending: mockStarting.current }),
    checkConnectorStatus: () => Promise.resolve({ connectorStatus: 'occupied' }),
  };
});
jest.mock('@/features/favorites', () => ({
  useIsFavorite: () => ({ data: undefined }),
  useToggleFavorite: () => ({ mutate: jest.fn(), isPending: false }),
}));
jest.mock('@/features/station-watch', () => ({
  useIsWatching: () => ({ data: undefined }),
  useToggleWatch: () => ({ mutate: jest.fn(), isPending: false }),
}));
jest.mock('@/features/payments', () => ({
  usePaymentMethods: () => ({ data: mockCards.current, refetch: jest.fn() }),
}));
jest.mock('@/features/sessions', () => ({ useActiveSessions: () => mockSessions.current }));
jest.mock('@/features/price-display', () => ({ usePriceDisplay: () => null }));
jest.mock('@/features/account', () => ({ useDriverBilling: () => ({ data: null }) }));
jest.mock('@/features/app-info', () => ({
  useSupportEnabled: () => false,
  useFeatures: () => ({ data: undefined }),
}));

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import en from '@/lib/i18n/en.json';
import { StartNotConfirmedError, StartUncheckedError } from '@/features/charge';
import { initTestI18n } from '@/test-utils/i18n';
import { FIRST_RENDER_TIMEOUT_MS } from '@/test-utils/timeouts';
import StationDetailScreen from '../../../app/(tabs)/charge/[stationId]/index';

const refetch = jest.fn();
const sessions = (rows: unknown[] | undefined, dataUpdatedAt: number, more = {}): void => {
  mockSessions.current = { data: rows, dataUpdatedAt, refetch, isRefetching: false, ...more };
};
const OWN = { id: 'ses_1', stationId: 'CS-1' };

function charger(status: string, more: Record<string, unknown> = {}): void {
  mockStation.current = {
    stationId: 'CS-1',
    isOnline: true,
    paymentEnabled: true,
    maintenance: null,
    evses: [
      {
        evseId: 1,
        connectors: [{ connectorId: 1, connectorType: 'Type2', status }],
        reservationExpiresAt: null,
        reserved: false,
        reservedByMe: false,
      },
      {
        evseId: 2,
        connectors: [{ connectorId: 1, connectorType: 'Type2', status: 'available' }],
        reservationExpiresAt: null,
        reserved: false,
        reservedByMe: false,
      },
    ],
    ...more,
  };
}

const disabled = (id: string): boolean =>
  screen.getByTestId(id).props.accessibilityState.disabled as boolean;

beforeAll(async () => {
  await initTestI18n();
  // The first render loads the screen.
}, FIRST_RENDER_TIMEOUT_MS);

beforeEach(() => {
  jest.clearAllMocks();
  mockCards.current = [{ id: 1, isDefault: true }];
  mockEvseFree.current = false;
  mockStarting.current = false;
  sessions([], 200);
  charger('occupied');
});

/** Taps Start and lets the start end with an error. */
async function startEndsWith(err: Error): Promise<void> {
  await render(<StationDetailScreen />);
  await fireEvent.press(screen.getByTestId('station-start'));
  await waitFor(() => expect(mockMutate).toHaveBeenCalledTimes(1));
  const [, handlers] = mockMutate.mock.calls[0] as [
    unknown,
    { onError: (e: Error) => void; onSettled: () => void },
  ];
  await act(async () => {
    handlers.onError(err);
    handlers.onSettled();
  });
}

describe('a start whose answer was lost', () => {
  it('offers another try after the server found no session', async () => {
    await startEndsWith(new StartNotConfirmedError());
    expect(screen.getByTestId('station-start-not-confirmed')).toHaveTextContent(
      en.charge.startNotConfirmed,
    );
    expect(disabled('station-start')).toBe(false);
  });

  it('offers no start while nobody could be asked, and clears up with the next answer', async () => {
    await startEndsWith(new StartUncheckedError());
    expect(screen.getByText(en.charge.startUnchecked)).toBeTruthy();
    expect(disabled('station-start')).toBe(true);
    await fireEvent.press(screen.getByTestId('station-start-ask-again'));
    expect(refetch).toHaveBeenCalledTimes(1);

    // The connection is back, and nothing runs: the driver may start again.
    sessions([], Date.now() + 1000);
    await screen.rerender(<StationDetailScreen />);
    expect(screen.queryByTestId('station-start-unchecked')).toBeNull();
    expect(disabled('station-start')).toBe(false);
  });

  it('leads to the session once the server names it, and offers no second start', async () => {
    await startEndsWith(new StartUncheckedError());
    sessions([OWN], Date.now() + 1000);
    await screen.rerender(<StationDetailScreen />);
    expect(screen.queryByTestId('station-start')).toBeNull();
    await fireEvent.press(screen.getByTestId('station-view-session'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 'ses_1' } });
  });
});

describe('a port nobody can start on', () => {
  it('says that it is in use, and asks for the own sessions first', async () => {
    charger('charging');
    sessions([], 50);
    await render(<StationDetailScreen />);
    expect(refetch).toHaveBeenCalled();
    expect(screen.getByTestId('station-port-refusal')).toHaveTextContent(en.charge.checkStatus);
    sessions([], 200);
    await screen.rerender(<StationDetailScreen />);
    expect(screen.getByTestId('station-port-refusal')).toHaveTextContent(en.charge.portInUse);
    expect(screen.queryByTestId('station-start')).toBeNull();
    expect(screen.queryByTestId('station-payment-card')).toBeNull();
  });

  it('leads to the driver’s own session there', async () => {
    charger('charging');
    sessions([OWN], 200);
    await render(<StationDetailScreen />);
    expect(screen.getByTestId('station-view-session')).toBeTruthy();
    expect(screen.queryByTestId('station-port-refusal')).toBeNull();
  });

  it('keeps the button of the driver’s own start while the port turns busy', async () => {
    charger('charging');
    mockStarting.current = true;
    await render(<StationDetailScreen />);
    expect(screen.getByTestId('station-start')).toBeTruthy();
  });
});

describe('a start that needs a credit card', () => {
  it('asks for one instead of offering a start the server refuses', async () => {
    mockCards.current = [];
    await render(<StationDetailScreen />);
    expect(screen.queryByTestId('station-start')).toBeNull();
    await fireEvent.press(screen.getByTestId('station-add-card-button'));
    expect(mockPush).toHaveBeenCalledWith('/account/payment-methods');
  });

  it.each([
    ['the port is free', true, []],
    ['an older server does not say', null, []],
    ['the credit cards are not read yet', false, undefined],
  ])('offers the start when %s', async (_when, free, cards) => {
    mockEvseFree.current = free;
    mockCards.current = cards;
    await render(<StationDetailScreen />);
    expect(screen.getByTestId('station-start')).toBeTruthy();
    expect(screen.queryByTestId('station-add-card')).toBeNull();
  });
});

describe('the charger itself', () => {
  it('says that it is out of service, and when maintenance ends', async () => {
    charger('available', {
      stationUnavailable: true,
      maintenance: { active: true, plannedEndAt: '2026-12-25T18:00:00Z', message: 'New cables' },
    });
    await render(<StationDetailScreen />);
    expect(screen.getByText(en.errors.STATION_UNAVAILABLE)).toBeTruthy();
    expect(screen.getByText(en.charge.maintenance)).toBeTruthy();
    expect(screen.getByText(/^Expected to resume around .*2026/)).toBeTruthy();
    expect(screen.getByText('New cables')).toBeTruthy();
    // The charger says why: no second reason at the port.
    expect(screen.queryByTestId('station-port-refusal')).toBeNull();
    expect(disabled('station-start')).toBe(true);
  });

  it('shows the time there beside the opening hours, unless it never closes', async () => {
    charger('available', { timezone: 'UTC', hoursOfOperation: 'Mon-Fri 8-18' });
    await render(<StationDetailScreen />);
    expect(screen.getByTestId('station-hours-now')).toHaveTextContent(/12:00/);
    charger('available', { timezone: 'UTC', hoursOfOperation: 'Open 24/7' });
    await screen.rerender(<StationDetailScreen />);
    expect(screen.queryByTestId('station-hours-now')).toBeNull();
  });
});
