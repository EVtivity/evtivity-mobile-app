// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

const mockGet = jest.fn();
const mockLoadProfile = jest.fn(async () => undefined);
const mockAuth = { status: 'authenticated', driver: {} as unknown, legal: 'clear' };

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: { get: (...args: unknown[]) => mockGet(...args) },
}));
const mockGoodbyes = jest.fn(async () => undefined);
jest.mock('@/lib/goodbye', () => ({ sendWaitingGoodbyes: () => mockGoodbyes() }));
jest.mock('@/lib/auth', () => ({
  useAuth: (select: (s: unknown) => unknown) =>
    select({ ...mockAuth, loadProfile: mockLoadProfile }),
}));

import React from 'react';
import { AppState } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { ConnectionNotice, OFFLINE_NOTICE_DELAY_MS } from '@/components/ui/ConnectionNotice';
import { PROBE_INTERVAL_MS, useConnectionWatch } from '@/features/connection';
import { reportContact, reportNoContact, useConnection } from '@/lib/connection';
import { queryClient } from '@/lib/query';
import { initTestI18n } from '@/test-utils/i18n';

function Watch(): null {
  useConnectionWatch();
  return null;
}

async function renderApp(): Promise<void> {
  await render(
    <QueryClientProvider client={queryClient}>
      <Watch />
      <ConnectionNotice />
    </QueryClientProvider>,
  );
}

const refetch = jest.spyOn(queryClient, 'refetchQueries').mockResolvedValue(undefined);

beforeAll(initTestI18n);
beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 11, 24, 14, 15) });
  jest.clearAllMocks();
  mockGet.mockResolvedValue({ version: '1' });
  mockAuth.driver = {};
  (AppState as { currentState: string }).currentState = 'active';
  useConnection.setState({ offline: false, lastContactAt: null });
});
afterEach(() => jest.useRealTimers());

it('shows from when the values are, not for a single lost request', async () => {
  reportContact();
  await renderApp();
  await act(async () => reportNoContact());
  expect(screen.queryByTestId('connection-notice')).toBeNull();
  await act(() => jest.advanceTimersByTimeAsync(OFFLINE_NOTICE_DELAY_MS));
  expect(screen.getByText(/Offline. Last connected at 2:15\sPM./)).toBeTruthy();

  await fireEvent.press(screen.getByTestId('connection-retry'));
  expect(refetch).toHaveBeenCalledWith({ type: 'active' });

  await act(async () => reportContact());
  expect(screen.queryByTestId('connection-notice')).toBeNull();
});

it('claims no time before the server ever answered', async () => {
  reportNoContact();
  await renderApp();
  expect(screen.getByText('Offline. The server cannot be reached.')).toBeTruthy();
});

it('asks the server again by itself, and reads what failed when it is back', async () => {
  reportNoContact();
  await renderApp();
  await act(() => jest.advanceTimersByTimeAsync(PROBE_INTERVAL_MS));
  expect(mockGet).toHaveBeenCalledWith('/v1/version');
  expect(refetch).not.toHaveBeenCalled();

  await act(async () => reportContact());
  // And tells the server about the sign-outs it missed.
  expect(mockGoodbyes).toHaveBeenCalledTimes(1);
  expect(refetch).toHaveBeenCalledTimes(1);
  const { predicate } = refetch.mock.calls[0]?.[0] as {
    predicate: (q: { state: { status: string; fetchFailureCount: number } }) => boolean;
  };
  expect(predicate({ state: { status: 'error', fetchFailureCount: 0 } })).toBe(true);
  expect(predicate({ state: { status: 'success', fetchFailureCount: 1 } })).toBe(true);
  expect(predicate({ state: { status: 'success', fetchFailureCount: 0 } })).toBe(false);
});

it('never asks while the app is in the background', async () => {
  reportNoContact();
  await renderApp();
  (AppState as { currentState: string }).currentState = 'background';
  await act(() => jest.advanceTimersByTimeAsync(PROBE_INTERVAL_MS * 3));
  expect(mockGet).not.toHaveBeenCalled();
});

it('loads the profile the start had to leave out', async () => {
  mockAuth.driver = null;
  await renderApp();
  await act(() => jest.advanceTimersByTimeAsync(PROBE_INTERVAL_MS));
  expect(mockLoadProfile).toHaveBeenCalledTimes(1);
});
