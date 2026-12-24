// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

const mockAsk = jest.fn();
const mockRead = jest.fn();
const mockFix = jest.fn();
const mockServices = jest.fn();

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: () => mockAsk(),
  getForegroundPermissionsAsync: () => mockRead(),
  getCurrentPositionAsync: () => mockFix(),
  hasServicesEnabledAsync: () => mockServices(),
  Accuracy: { Balanced: 3 },
}));

import { AppState, Linking } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { POSITION_TIMEOUT_MS, usePosition } from '@/features/position';

const granted = { status: 'granted', canAskAgain: true };
let onAppState: (next: string) => void = () => undefined;

beforeEach(() => {
  jest.clearAllMocks();
  mockAsk.mockResolvedValue(granted);
  mockServices.mockResolvedValue(true);
  mockFix.mockResolvedValue({ coords: { latitude: 1, longitude: 2 } });
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, cb: never) => {
    onAppState = cb;
    return { remove: jest.fn() };
  }) as never);
});

it('finds the position', async () => {
  const { result } = await renderHook(() => usePosition());
  await waitFor(() => expect(result.current.state).toBe('found'));
  expect(result.current.coords).toEqual({ lat: 1, lng: 2 });
});

it('says that it is off, opens the settings, and finds it when the driver comes back', async () => {
  mockAsk.mockResolvedValue({ status: 'denied', canAskAgain: false });
  const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  const { result } = await renderHook(() => usePosition());
  await waitFor(() => expect(result.current.state).toBe('off'));
  await act(async () => result.current.turnOn());
  expect(settings).toHaveBeenCalled();
  mockRead.mockResolvedValue(granted);
  await act(async () => onAppState('active'));
  await waitFor(() => expect(result.current.state).toBe('found'));
});

it('is off when the phone has no position for any app', async () => {
  mockFix.mockRejectedValue(new Error('Location services are disabled'));
  mockServices.mockResolvedValue(false);
  const { result } = await renderHook(() => usePosition());
  await waitFor(() => expect(result.current.state).toBe('off'));
});

it('stops waiting for a fix that never comes, and tries again when asked', async () => {
  jest.useFakeTimers();
  mockFix.mockReturnValueOnce(new Promise(() => undefined));
  const { result } = await renderHook(() => usePosition());
  await act(() => jest.advanceTimersByTimeAsync(POSITION_TIMEOUT_MS));
  expect(result.current.state).toBe('not_found');
  await act(async () => result.current.turnOn());
  await act(() => jest.advanceTimersByTimeAsync(0));
  expect(result.current.state).toBe('found');
  jest.useRealTimers();
});
