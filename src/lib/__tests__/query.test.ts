// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { AppState } from 'react-native';
import { focusManager, type QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';

type ChangeHandler = (status: string) => void;
let changeCb: ChangeHandler = () => undefined;
jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, cb: ChangeHandler) => {
  changeCb = cb;
  return { remove: jest.fn() };
}) as never);
const focusSpy = jest.spyOn(focusManager, 'setFocused').mockImplementation(() => undefined);

// Required after the spies are installed so the module's import-time wiring is
// captured.
const { queryClient } = require('@/lib/query') as { queryClient: QueryClient };

beforeEach(() => {
  focusSpy.mockClear();
});

describe('app focus wiring', () => {
  it('marks the query focus manager active only in the foreground', () => {
    changeCb('active');
    expect(focusSpy).toHaveBeenLastCalledWith(true);
    changeCb('background');
    expect(focusSpy).toHaveBeenLastCalledWith(false);
  });
});

describe('retry policy', () => {
  const retry = queryClient.getDefaultOptions().queries?.retry as (
    count: number,
    error: unknown,
  ) => boolean;

  it('never retries auth and validation failures', () => {
    expect(retry(0, new ApiError(401, null))).toBe(false);
    expect(retry(0, new ApiError(409, null))).toBe(false);
  });
  it('retries transient failures up to twice', () => {
    expect(retry(0, new ApiError(500, null))).toBe(true);
    expect(retry(1, new Error('network'))).toBe(true);
    expect(retry(2, new ApiError(500, null))).toBe(false);
  });
});
