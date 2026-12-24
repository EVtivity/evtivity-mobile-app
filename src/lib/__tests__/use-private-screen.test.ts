// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

const mockFocused = { current: true };
const mockPrevent = jest.fn(async (_key: string) => undefined);
const mockAllow = jest.fn(async (_key: string) => undefined);
jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: (key: string) => mockPrevent(key),
  allowScreenCaptureAsync: (key: string) => mockAllow(key),
}));
jest.mock('@/lib/use-screen-query', () => ({ useScreenFocused: () => mockFocused.current }));

import { renderHook } from '@testing-library/react-native';
import { usePrivateScreen } from '@/lib/use-private-screen';

it('blocks screenshots only while the screen is in front', async () => {
  mockPrevent.mockRejectedValueOnce(new Error('not supported'));
  mockAllow.mockRejectedValueOnce(new Error('not supported'));
  const { rerender } = await renderHook(() => usePrivateScreen());
  const key = mockPrevent.mock.calls[0]?.[0];
  expect(mockAllow).not.toHaveBeenCalled();
  mockFocused.current = false;
  await rerender(undefined);
  expect(mockAllow).toHaveBeenCalledWith(key);
  mockFocused.current = true;
  await rerender(undefined);
  expect(mockPrevent).toHaveBeenCalledTimes(2);
});
