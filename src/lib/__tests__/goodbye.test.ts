// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

const mockKeychain = new Map<string, string>();
const mockRenew = jest.fn();
const mockUnregister = jest.fn();
const mockPost = jest.fn();

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockKeychain.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => void mockKeychain.set(key, value)),
  deleteItemAsync: jest.fn(async (key: string) => void mockKeychain.delete(key)),
}));
jest.mock('@/lib/device', () => ({ SECURE_STORE_OPTS: {} }));
jest.mock('@/lib/session', () => ({ renewTokens: (token: string) => mockRenew(token) }));
jest.mock('@/lib/push', () => ({
  unregisterPushToken: (push: string, token: string) => mockUnregister(push, token),
}));
jest.mock('@/lib/api', () => {
  class ApiError extends Error {
    readonly status: number;
    constructor(code: number) {
      super();
      this.status = code;
    }
  }
  return { ApiError, api: { post: (...args: unknown[]) => mockPost(...args) } };
});

type Goodbye = typeof import('@/lib/goodbye');

/** The module as after a start of the app: only the keychain is left. */
function start(): { goodbye: Goodbye; offline: Error; refused: Error } {
  let out = {} as ReturnType<typeof start>;
  jest.isolateModules(() => {
    const { ApiError } = require('@/lib/api') as { ApiError: new (status: number) => Error };
    out = {
      goodbye: require('@/lib/goodbye') as Goodbye,
      offline: new ApiError(0),
      refused: new ApiError(401),
    };
  });
  return out;
}

const KNOWN = { token: 'a', refreshToken: 'r', expiresIn: 0 };
const waiting = (): unknown => JSON.parse(mockKeychain.get('ev_goodbyes') ?? '[]');
const LOGOUT = '/v1/portal/auth/logout';

beforeEach(() => {
  mockKeychain.clear();
  jest.clearAllMocks();
  mockUnregister.mockResolvedValue(undefined);
  mockPost.mockResolvedValue(undefined);
});

it('removes the push token, then ends the session, and forgets both', async () => {
  const { goodbye } = start();
  await goodbye.sayGoodbye('r', 'push', KNOWN);
  expect(mockUnregister).toHaveBeenCalledWith('push', 'a');
  expect(mockPost).toHaveBeenCalledWith(LOGOUT, { refreshToken: 'r' }, { token: 'a' });
  expect(mockRenew).not.toHaveBeenCalled();
  expect(waiting()).toEqual([]);
});

it('waits without a connection, also over a start of the app, and tries again', async () => {
  const first = start();
  mockUnregister.mockRejectedValue(first.offline);
  await first.goodbye.sayGoodbye('r', 'push', KNOWN);
  expect(mockPost).not.toHaveBeenCalled();
  expect(waiting()).toEqual([{ refreshToken: 'r', pushToken: 'push' }]);

  // No answer to the renewal either.
  const second = start();
  mockRenew.mockResolvedValueOnce(null);
  await second.goodbye.sendWaitingGoodbyes();
  expect(waiting()).toHaveLength(1);

  // The push token goes, the logout is lost: the renewed token is the one kept.
  mockRenew.mockResolvedValueOnce({ token: 'a2', refreshToken: 'r2', expiresIn: 900 });
  mockUnregister.mockResolvedValue(undefined);
  mockPost.mockRejectedValueOnce(second.offline);
  await second.goodbye.sendWaitingGoodbyes();
  expect(waiting()).toEqual([{ refreshToken: 'r2', pushToken: null }]);

  const third = start();
  mockUnregister.mockClear();
  mockRenew.mockResolvedValueOnce({ token: 'a3', refreshToken: 'r3', expiresIn: 900 });
  await third.goodbye.sendWaitingGoodbyes();
  expect(mockRenew).toHaveBeenLastCalledWith('r2');
  expect(mockUnregister).not.toHaveBeenCalled();
  expect(mockPost).toHaveBeenLastCalledWith(LOGOUT, { refreshToken: 'r3' }, { token: 'a3' });
  expect(waiting()).toEqual([]);
});

it('is done when the server refuses: the session is over there', async () => {
  const { goodbye, refused } = start();
  mockRenew.mockResolvedValue('refused');
  await goodbye.sayGoodbye('r', 'push', null);
  expect(waiting()).toEqual([]);
  mockUnregister.mockRejectedValue(refused);
  mockPost.mockRejectedValue(new Error('anything else'));
  await goodbye.sayGoodbye('r', 'push', KNOWN);
  expect(waiting()).toEqual([]);
});

it('keeps the last five, and works in memory without a keychain', async () => {
  const store = jest.requireMock<Record<string, jest.Mock>>('expo-secure-store');
  store.getItemAsync?.mockRejectedValueOnce(new Error('keychain'));
  store.setItemAsync?.mockRejectedValue(new Error('keychain'));
  const { goodbye, offline } = start();
  mockUnregister.mockRejectedValue(offline);
  for (let i = 0; i < 6; i += 1) {
    const refreshToken = `r${i}`;
    await goodbye.sayGoodbye(refreshToken, 'push', { ...KNOWN, refreshToken });
  }
  mockRenew.mockResolvedValue('refused');
  await goodbye.sendWaitingGoodbyes();
  expect(mockRenew.mock.calls.map(([token]) => token as string)).toEqual([
    'r1',
    'r2',
    'r3',
    'r4',
    'r5',
  ]);
});

it('says a waiting goodbye once when the connection and the start both send it', async () => {
  const { goodbye, offline } = start();
  mockPost.mockRejectedValueOnce(offline);
  await goodbye.sayGoodbye('r', null, KNOWN);
  mockRenew.mockResolvedValue(KNOWN);
  mockPost.mockClear();
  await Promise.all([goodbye.sendWaitingGoodbyes(), goodbye.sendWaitingGoodbyes()]);
  expect(mockPost).toHaveBeenCalledTimes(1);
});
