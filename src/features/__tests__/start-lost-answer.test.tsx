// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// A start whose answer is lost on the way: the app finds the session instead
// of offering a second start.

const mockPost = jest.fn();
const mockGetData = jest.fn();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: {
    post: (...args: unknown[]) => mockPost(...args),
    getData: (...args: unknown[]) => mockGetData(...args),
  },
}));

import React from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  LOST_START_INTERVAL_MS,
  LOST_START_SEARCH_MS,
  StartUnknownError,
  useStartCharging,
} from '@/features/charge';
import { ApiError } from '@/lib/api';

const lost = new ApiError(0, { code: 'NETWORK_ERROR' });
const onLostAnswer = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

async function start(): Promise<Promise<unknown>> {
  const client = new QueryClient();
  const { result } = await renderHook(() => useStartCharging(), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  let started: Promise<unknown> = Promise.resolve();
  await act(async () => {
    started = result.current
      .mutateAsync({ stationId: 'CS-1', evseId: 1, onLostAnswer })
      .catch((err: unknown) => err);
  });
  return [started] as never;
}

const wait = (ms: number): Promise<void> => act(() => jest.advanceTimersByTimeAsync(ms));

it('opens the session the start made', async () => {
  mockPost.mockRejectedValue(lost);
  mockGetData
    .mockRejectedValueOnce(lost)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ id: 'ses_1', stationId: 'CS-1' }]);
  const [started] = (await start()) as unknown as [Promise<unknown>];
  expect(onLostAnswer).toHaveBeenCalled();
  await wait(LOST_START_INTERVAL_MS * 3);
  await expect(started).resolves.toEqual({ sessionId: 'ses_1' });
  expect(mockPost).toHaveBeenCalledTimes(1);
});

it('says that it does not know when no session shows up', async () => {
  mockPost.mockRejectedValue(lost);
  mockGetData.mockResolvedValue([{ id: 'ses_9', stationId: 'ANOTHER' }]);
  const [started] = (await start()) as unknown as [Promise<unknown>];
  await wait(LOST_START_SEARCH_MS + LOST_START_INTERVAL_MS);
  await expect(started).resolves.toBeInstanceOf(StartUnknownError);
});

it('passes a refusal on and looks for nothing', async () => {
  const refused = new ApiError(402, { code: 'PAYMENT_PREAUTH_FAILED' });
  mockPost.mockRejectedValue(refused);
  const [started] = (await start()) as unknown as [Promise<unknown>];
  await expect(started).resolves.toBe(refused);
  expect(mockGetData).not.toHaveBeenCalled();
});
