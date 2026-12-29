// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The operator turned reservations off: no new one, and the way to an upcoming one stays.

const mockGetData = jest.fn();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: {
    getData: (...args: unknown[]) => mockGetData(...args),
  },
}));
let mockStatus = 'authenticated';
jest.mock('@/lib/auth', () => ({
  useAuth: (select: (s: { status: string }) => unknown) => select({ status: mockStatus }),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('react-native-svg', () => new Proxy({ __esModule: true }, { get: () => () => null }));
jest.mock('@/lib/haptics', () => ({ tapLight: jest.fn() }));
jest.mock('@/components/icons', () => new Proxy({ __esModule: true }, { get: () => () => null }));
jest.mock('@/components/AppHeader', () => ({ AppHeader: () => null }));
jest.mock('@/features/useReservationCancel', () => ({
  useReservationCancel: () => ({ cancel: jest.fn(), cancellingId: null }),
}));
jest.mock('@/components/ui', () => {
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  const { uiMock } =
    jest.requireActual<typeof import('@/test-utils/ui-mock')>('@/test-utils/ui-mock');
  return {
    ...uiMock,
    AddButton: ({ title }: { title: string }) => <RN.Text>{title}</RN.Text>,
    Segmented: () => null,
  };
});

import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TabBar } from '@/components/TabBar';
import en from '@/lib/i18n/en.json';
import { initTestI18n } from '@/test-utils/i18n';
import { FIRST_RENDER_TIMEOUT_MS } from '@/test-utils/timeouts';
import ReservationsScreen from '../../../app/(tabs)/reservations/index';

const row = (status: string): unknown => ({
  id: 'rsv_1',
  stationOcppId: 'CS-1',
  status,
  startsAt: null,
  expiresAt: '2026-12-30T10:00:00Z',
  createdAt: '2026-12-29T10:00:00Z',
});

let features: Record<string, unknown>;

async function open(node: React.JSX.Element): Promise<void> {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  client.setQueryData(['features'], features);
  await render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  // Until the answer of the list is on the screen: the client tells its readers in a timeout.
  await act(() => new Promise((done) => setTimeout(done, 20)));
}
const bar = (
  <TabBar
    {...({
      state: { index: 0, routes: [{ name: 'index' }] },
      navigation: {},
    } as never as Parameters<typeof TabBar>[0])}
  />
);

beforeAll(initTestI18n, FIRST_RENDER_TIMEOUT_MS);
beforeEach(() => {
  jest.clearAllMocks();
  features = { reservationEnabled: false };
  mockGetData.mockResolvedValue([]);
  mockStatus = 'authenticated';
});

it.each(['scheduled', 'active', 'in_use'])('keeps the tab for a %s reservation', async (status) => {
  mockGetData.mockResolvedValue([row(status)]);
  await open(bar);
  expect(await screen.findByTestId('tab-reservations')).toBeTruthy();
});

it.each([[[]], [[row('used'), row('cancelled')]]])(
  'hides the tab without an upcoming reservation (%#)',
  async (rows) => {
    mockGetData.mockResolvedValue(rows);
    await open(bar);
    expect(mockGetData).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('tab-reservations')).toBeNull();
    expect(screen.getByTestId('tab-account')).toBeTruthy();
  },
);

it('shows the tab while reservations are on, without reading the list', async () => {
  features = { reservationEnabled: true };
  await open(bar);
  expect(screen.getByTestId('tab-reservations')).toBeTruthy();
  expect(mockGetData).not.toHaveBeenCalled();
});

it('asks for no reservations while nobody is signed in', async () => {
  mockStatus = 'unauthenticated';
  await open(bar);
  expect(mockGetData).not.toHaveBeenCalled();
  expect(screen.queryByTestId('tab-reservations')).toBeNull();
});

it('lists the reservations with the note in place of the button', async () => {
  mockGetData.mockResolvedValue([row('scheduled')]);
  await open(<ReservationsScreen />);
  expect(screen.getByText(en.reservations.newTurnedOff)).toBeTruthy();
  expect(screen.queryByText(en.reservations.new)).toBeNull();
  expect(screen.getByText('CS-1')).toBeTruthy();
  expect(screen.getByText(en.reservations.cancel)).toBeTruthy();
});

it('offers a new reservation while they are on', async () => {
  features = { reservationEnabled: true };
  await open(<ReservationsScreen />);
  expect(screen.getByText(en.reservations.new)).toBeTruthy();
  expect(screen.queryByText(en.reservations.newTurnedOff)).toBeNull();
});
