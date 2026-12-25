// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { ApiError } from './api';

// A write whose answer was lost may have worked: the request can have arrived,
// and the server can still be busy with it (it waits up to half a minute for a
// charger). Before the app says anything, and before it offers a second try, it
// looks at what the server has.

export const LOOKUP_MS = 45_000;
export const LOOKUP_INTERVAL_MS = 3_000;

/** Whether the answer of a write was lost, as opposed to a refusal. */
export function isLostAnswer(err: unknown): boolean {
  return err instanceof ApiError && err.isUnreachable;
}

export type Lookup<T> =
  | { kind: 'found'; value: T }
  /** The server answered, to the end, that it is not there. */
  | { kind: 'absent' }
  /** The server could not be asked. */
  | { kind: 'unknown' };

/**
 * Asks `find` until it finds something or the time is over. `find` gives null
 * when the server answered without it, and throws when it could not be asked.
 * With `answers`, so many answers without it are enough.
 */
export async function lookUp<T>(
  find: () => Promise<T | null>,
  { forMs = LOOKUP_MS, answers = Infinity }: { forMs?: number; answers?: number } = {},
): Promise<Lookup<T>> {
  const until = Date.now() + forMs;
  let answered = false;
  let count = 0;
  do {
    await new Promise((resolve) => setTimeout(resolve, LOOKUP_INTERVAL_MS));
    try {
      const value = await find();
      if (value != null) return { kind: 'found', value };
      answered = true;
      count += 1;
    } catch (err) {
      if (!isLostAnswer(err)) throw err;
      answered = false;
    }
  } while (Date.now() < until && count < answers);
  return { kind: answered ? 'absent' : 'unknown' };
}
