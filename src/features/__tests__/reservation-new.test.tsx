// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The new reservation screen confirms a created reservation with the
// portal's success message and goes back, rendered with the real English
// catalogue.

const mockBack = jest.fn();
const mockToast = jest.fn();
const mockShowApiError = jest.fn();
const mockMutateAsync = jest.fn();

const evse = (evseId: number, reserved = false): unknown => ({
  evseId,
  reserved,
  reservedByMe: false,
  connectors: [{ connectorId: 1, status: 'available' }],
});
const mockEvses: { current: unknown[] } = { current: [] };

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack }),
  useLocalSearchParams: () => ({ stationId: 'STATION-1' }),
}));

jest.mock('@/components/icons', () => ({ MapPin: (): null => null }));

jest.mock('@/features/reservations', () => ({
  useCreateReservation: () => ({ mutateAsync: mockMutateAsync, isPending: false }),
}));
const mockWindow = jest.fn();
jest.mock('@/components/ReservationCosts', () => ({
  ReservationCosts: ({ window }: { window: unknown }) => {
    mockWindow(window);
    return null;
  },
}));
jest.mock('@/components/ConnectorTile', () => {
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    ConnectorTile: ({
      port,
      disabled,
      selected,
      onPress,
    }: {
      port: number;
      disabled: boolean;
      selected: boolean;
      onPress: () => void;
    }) => (
      <RN.Pressable
        testID={`port-${String(port)}`}
        accessibilityState={{ disabled, selected }}
        disabled={disabled}
        onPress={onPress}
      />
    ),
  };
});
jest.mock('@/features/price-display', () => ({ usePriceDisplay: () => 'gross' }));
jest.mock('@/features/app-info', () => ({
  useFeatures: () => ({ data: { currency: 'USD', reservationMaxHours: 2 } }),
}));

jest.mock('@/features/charge', () => ({
  useSearchChargers: () => ({ data: [], isFetching: false }),
  useStationInfo: () => ({
    data: {
      timezone: 'Asia/Kolkata',
      isOnline: true,
      maintenance: null,
      evses: mockEvses.current,
    },
  }),
}));

// The ui barrel pulls in reanimated (no native worklets under jest): light
// stand-ins for what the screen renders.
jest.mock('@/components/ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  const { Text } =
    jest.requireActual<typeof import('@/components/ui/Text')>('@/components/ui/Text');
  const Box = ({ children }: { children?: React.ReactNode }) =>
    React.createElement(RN.View, null, children);
  return {
    Text,
    Screen: Box,
    Card: Box,
    Badge: () => null,
    Spinner: () => null,
    BackButton: () => null,
    Chip: ({ label, onPress }: { label: string; onPress: () => void }) =>
      React.createElement(RN.Pressable, { onPress }, React.createElement(Text, null, label)),
    ChipGroup: () => null,
    Field: ({ testID, value }: { testID?: string; value: string }) =>
      React.createElement(RN.TextInput, { testID, value }),
    Button: ({
      title,
      testID,
      onPress,
      disabled,
    }: {
      title: string;
      testID?: string;
      onPress?: () => void;
      disabled?: boolean;
    }) =>
      React.createElement(
        RN.Pressable,
        { testID, onPress, disabled, accessibilityRole: 'button' },
        React.createElement(Text, null, title),
      ),
    useToast: () => ({ show: mockToast }),
    useApiErrorToast: () => mockShowApiError,
  };
});

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { initTestI18n } from '@/test-utils/i18n';
import { FIRST_RENDER_TIMEOUT_MS } from '@/test-utils/timeouts';
import NewReservationScreen from '../../../app/(tabs)/reservations/new';

beforeAll(async () => {
  await initTestI18n();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockEvses.current = [evse(1)];
});

it(
  'says the reservation was created and goes back',
  async () => {
    mockMutateAsync.mockResolvedValue({ id: 'r1' });
    const screen = await render(<NewReservationScreen />);
    await fireEvent.press(screen.getByTestId('reservation-submit'));
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Reservation created.', 'success'));
    expect(mockMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ stationId: 'STATION-1' }),
    );
    expect(mockBack).toHaveBeenCalled();
  },
  FIRST_RENDER_TIMEOUT_MS,
);

it('shows the error and stays when the reservation fails', async () => {
  const err = new Error('refused');
  mockMutateAsync.mockRejectedValue(err);
  const screen = await render(<NewReservationScreen />);
  await fireEvent.press(screen.getByTestId('reservation-submit'));
  await waitFor(() => expect(mockShowApiError).toHaveBeenCalledWith(err));
  expect(mockToast).not.toHaveBeenCalled();
  expect(mockBack).not.toHaveBeenCalled();
});

it('prices the chosen window, on the clock of the site, before it is booked', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-24T18:10:00Z'));
  mockMutateAsync.mockResolvedValue({ id: 'r1' });
  const screen = await render(<NewReservationScreen />);
  expect(mockWindow).toHaveBeenLastCalledWith({
    stationId: 'STATION-1',
    evseId: 1,
    expiresAt: '2026-12-24T19:10:00.000Z',
  });
  expect(screen.getByText('Maximum reservation duration is 2 hours.')).toBeTruthy();

  // 18:10 UTC is 11:40 PM at the site: its first start time is midnight there.
  await fireEvent.press(screen.getByText('Schedule'));
  expect(screen.getByText('Times in Asia/Kolkata')).toBeTruthy();
  await fireEvent.press(screen.getByText(/^12:30\sAM$/));
  const window = {
    stationId: 'STATION-1',
    evseId: 1,
    startsAt: '2026-12-24T19:00:00.000Z',
    expiresAt: '2026-12-24T20:00:00.000Z',
  };
  expect(mockWindow).toHaveBeenLastCalledWith(window);
  await fireEvent.press(screen.getByTestId('reservation-submit'));
  await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledWith(window));
  jest.restoreAllMocks();
});

it('asks which port to reserve, and offers none that is reserved', async () => {
  mockEvses.current = [evse(1), evse(2, true), evse(3)];
  mockMutateAsync.mockResolvedValue({ id: 'r1' });
  const screen = await render(<NewReservationScreen />);
  await fireEvent.press(screen.getByTestId('reservation-submit'));
  expect(mockMutateAsync).not.toHaveBeenCalled();
  expect(screen.getByTestId('port-2')).toBeDisabled();
  await fireEvent.press(screen.getByTestId('port-3'));
  await fireEvent.press(screen.getByTestId('reservation-submit'));
  await waitFor(() =>
    expect(mockMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ evseId: 3 })),
  );
});
