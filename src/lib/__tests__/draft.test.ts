// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

let mockEpoch = 1;
jest.mock('@/lib/session', () => ({ sessionEpoch: () => mockEpoch }));

import { act, renderHook } from '@testing-library/react-native';
import { useDraft } from '@/lib/draft';

it('is there again after its screen was gone, each under its own key', async () => {
  const first = await renderHook(() => useDraft('case-1', ''));
  await act(async () => first.result.current[1]('It stopped'));
  await first.unmount();
  const again = await renderHook(() => useDraft('case-1', ''));
  expect(again.result.current[0]).toBe('It stopped');
  const other = await renderHook(() => useDraft('case-2', ''));
  expect(other.result.current[0]).toBe('');
});

it('is gone once it is sent, also when the screen went away meanwhile', async () => {
  const first = await renderHook(() => useDraft('case-3', ''));
  await act(async () => first.result.current[1]('It stopped'));
  const set = first.result.current[1];
  await first.unmount();
  set((now) => (now === 'It stopped' ? '' : now));
  const again = await renderHook(() => useDraft('case-3', ''));
  expect(again.result.current[0]).toBe('');
});

it('never reaches the next driver on the phone', async () => {
  const first = await renderHook(() => useDraft('case-4', ''));
  await act(async () => first.result.current[1]('It stopped'));
  await first.unmount();
  mockEpoch += 1;
  const next = await renderHook(() => useDraft('case-4', ''));
  expect(next.result.current[0]).toBe('');
});
