// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

/**
 * fetch that gives up after `timeoutMs`, `read` included: the headers can
 * arrive and the body never. React Native sets no timeout of its own, so
 * without one a request on a dead connection never ends and the screen waits
 * forever. The caller's own signal still aborts it.
 */
export async function fetchWithTimeout<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  read: (res: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const abort = (): void => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  if (init.signal?.aborted === true) abort();
  init.signal?.addEventListener('abort', abort);
  // Raced, not only aborted: an abort does not end every body that is being read.
  const aborted = new Promise<never>((_resolve, reject) => {
    const fail = (): void => reject(new Error('aborted'));
    if (controller.signal.aborted) fail();
    else controller.signal.addEventListener('abort', fail);
  });
  try {
    return await Promise.race([
      fetch(url, { ...init, signal: controller.signal }).then(read),
      aborted,
    ]);
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', abort);
  }
}
