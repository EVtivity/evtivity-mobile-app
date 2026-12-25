// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { ApiError } from '@/lib/api';
import { isLostAnswer, LOOKUP_INTERVAL_MS, lookUp } from '@/lib/lost-answer';

const lost = new ApiError(0, { code: 'NETWORK_ERROR' });
const refused = new ApiError(401, { code: 'UNAUTHORIZED' });

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** The result of three tries. */
async function look(find: () => Promise<string | null>): Promise<unknown> {
  const result = lookUp(find, { forMs: LOOKUP_INTERVAL_MS * 3 }).catch((err: unknown) => err);
  await jest.advanceTimersByTimeAsync(LOOKUP_INTERVAL_MS * 4);
  return result;
}

it('tells a lost answer from a refusal', () => {
  expect(isLostAnswer(lost)).toBe(true);
  expect(isLostAnswer(refused)).toBe(false);
  expect(isLostAnswer(new Error('else'))).toBe(false);
});

it('finds it once the server has it', async () => {
  const find = jest.fn().mockRejectedValueOnce(lost).mockResolvedValueOnce(null);
  expect(await look(find.mockResolvedValue('it'))).toEqual({ kind: 'found', value: 'it' });
  expect(find).toHaveBeenCalledTimes(3);
});

it('says absent only when the server answered at the end', async () => {
  expect(await look(async () => null)).toEqual({ kind: 'absent' });
  const find = jest.fn().mockResolvedValueOnce(null).mockRejectedValue(lost);
  expect(await look(find)).toEqual({ kind: 'unknown' });
});

it('passes a refusal on', async () => {
  const find = jest.fn().mockRejectedValue(refused);
  expect(await look(find)).toBe(refused);
  expect(find).toHaveBeenCalledTimes(1);
});

it('stops after enough answers without it', async () => {
  const find = jest.fn().mockRejectedValueOnce(lost).mockResolvedValue(null);
  const result = lookUp(find, { answers: 2 });
  await jest.advanceTimersByTimeAsync(LOOKUP_INTERVAL_MS * 3);
  await expect(result).resolves.toEqual({ kind: 'absent' });
  expect(find).toHaveBeenCalledTimes(3);
});
