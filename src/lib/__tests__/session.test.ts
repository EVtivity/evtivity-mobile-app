// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

export {};

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockStorage.set(key, value),
    removeItem: async (key: string) => void mockStorage.delete(key),
  },
}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'when_unlocked_this_device_only',
}));
jest.mock('@/lib/config', () => ({ API_BASE_URL: 'http://api.test' }));
jest.mock('@/lib/device', () => ({
  deviceHeaders: jest.fn(async () => ({
    Accept: 'application/json',
    'X-Client': 'mobile',
    'X-Device-Id': 'dev-1',
  })),
  SECURE_STORE_OPTS: { keychainAccessible: 'when_unlocked_this_device_only' },
}));

type SessionModule = typeof import('@/lib/session');
interface StoreMock {
  getItemAsync: jest.Mock;
  setItemAsync: jest.Mock;
  deleteItemAsync: jest.Mock;
}

function load(): { session: SessionModule; store: StoreMock } {
  let out = {} as { session: SessionModule; store: StoreMock };
  jest.isolateModules(() => {
    const store = require('expo-secure-store') as StoreMock;
    const session = require('@/lib/session') as SessionModule;
    out = { session, store };
  });
  return out;
}

const okJson = (body: unknown): Response =>
  ({ ok: true, json: async () => body }) as unknown as Response;

beforeEach(() => {
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn();
});

describe('loadSession', () => {
  it('hydrates state and reports a session when a refresh token exists', async () => {
    const { session, store } = load();
    store.getItemAsync
      .mockResolvedValueOnce('access')
      .mockResolvedValueOnce('refresh')
      .mockResolvedValueOnce('123');
    await expect(session.loadSession()).resolves.toBe(true);
    expect(session.getAccessToken()).toBe('access');
    expect(session.getRefreshToken()).toBe('refresh');
    expect(session.hasSession()).toBe(true);
  });

  it('reports no session and zero expiry when nothing is stored', async () => {
    const { session, store } = load();
    store.getItemAsync.mockResolvedValue(null);
    await expect(session.loadSession()).resolves.toBe(false);
    expect(session.isAccessTokenStale()).toBe(true);
  });
});

describe('setSession / clearSession', () => {
  it('persists all three values with hardened keychain options', async () => {
    const { session, store } = load();
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 900 });
    const opts = { keychainAccessible: 'when_unlocked_this_device_only' };
    expect(store.setItemAsync).toHaveBeenCalledWith('ev_access_token', 'a', opts);
    expect(store.setItemAsync).toHaveBeenCalledWith('ev_refresh_token', 'r', opts);
    expect(store.setItemAsync).toHaveBeenCalledWith('ev_expires_at', expect.any(String), opts);
    expect(session.isAccessTokenStale()).toBe(false);
  });

  it('deletes all three values', async () => {
    const { session, store } = load();
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 900 });
    await session.clearSession();
    expect(store.deleteItemAsync).toHaveBeenCalledTimes(3);
    expect(session.hasSession()).toBe(false);
  });
});

describe('isAccessTokenStale', () => {
  it('is stale when no access token is present', () => {
    const { session } = load();
    expect(session.isAccessTokenStale()).toBe(true);
  });
  it('is stale once inside the refresh skew window', async () => {
    const { session } = load();
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    expect(session.isAccessTokenStale()).toBe(true);
  });
});

describe('refreshSession', () => {
  it('returns false without a refresh token and never calls the network', async () => {
    const { session } = load();
    await expect(session.refreshSession()).resolves.toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('stores the rotated tokens on success', async () => {
    const { session } = load();
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    (global.fetch as jest.Mock).mockResolvedValue(
      okJson({ token: 'a2', refreshToken: 'r2', expiresIn: 900 }),
    );
    await expect(session.refreshSession()).resolves.toBe(true);
    expect(session.getAccessToken()).toBe('a2');
    expect(global.fetch).toHaveBeenCalledWith(
      'http://api.test/v1/portal/auth/refresh',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('forces logout when the server rejects the refresh token', async () => {
    const { session } = load();
    const onLogout = jest.fn();
    session.setOnLogout(onLogout);
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401 } as Response);
    await expect(session.refreshSession()).resolves.toBe(false);
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(session.hasSession()).toBe(false);
  });

  it.each([
    [401, 'INVALID_REFRESH_TOKEN'],
    [401, 'MFA_ENROLLMENT_REQUIRED'],
    [400, 'VALIDATION_ERROR'],
  ])('signs out once on a refused renewal (%s %s)', async (status, code) => {
    const { session } = load();
    const onLogout = jest.fn();
    const onRenew = jest.fn();
    session.setOnLogout(onLogout);
    session.setOnRenew(onRenew);
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status,
      json: async () => ({ code }),
    } as Response);
    await expect(session.refreshSession()).resolves.toBe(false);
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(onRenew).not.toHaveBeenCalled();
    expect(session.hasSession()).toBe(false);
    // No session left: a later call never asks the server again.
    await expect(session.refreshSession()).resolves.toBe(false);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it.each([408, 429, 500, 503])('keeps the session on a transient %s', async (status) => {
    const { session } = load();
    const onLogout = jest.fn();
    session.setOnLogout(onLogout);
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status } as Response);
    await expect(session.refreshSession()).resolves.toBe(false);
    expect(onLogout).not.toHaveBeenCalled();
    expect(session.hasSession()).toBe(true);
  });

  it.each([
    ['a proxy page', { ok: false, status: 404, json: () => Promise.reject(new Error('html')) }],
    ['a Wi-Fi login', { ok: false, status: 403, json: async () => null }],
    ['a login page answering 200', { ok: true, status: 200, json: async () => ({}) }],
  ])('keeps the session when %s answers instead of the API', async (_name, reply) => {
    const { session } = load();
    const onLogout = jest.fn();
    session.setOnLogout(onLogout);
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    (global.fetch as jest.Mock).mockResolvedValue(reply);
    await expect(session.refreshSession()).resolves.toBe(false);
    expect(onLogout).not.toHaveBeenCalled();
    expect(session.getRefreshToken()).toBe('r');
  });

  it('sends the refresh token with the device headers and reports the renewal', async () => {
    const { session } = load();
    const onRenew = jest.fn();
    session.setOnRenew(onRenew);
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    (global.fetch as jest.Mock).mockResolvedValue(
      okJson({ token: 'a2', refreshToken: 'r2', expiresIn: 900 }),
    );
    await expect(session.refreshSession()).resolves.toBe(true);
    const init = (global.fetch as jest.Mock).mock.calls[0]?.[1] as {
      headers: Record<string, string>;
      body: string;
    };
    expect(init.headers).toMatchObject({ 'X-Client': 'mobile', 'X-Device-Id': 'dev-1' });
    expect(JSON.parse(init.body)).toEqual({ refreshToken: 'r' });
    expect(session.getRefreshToken()).toBe('r2');
    expect(onRenew).toHaveBeenCalledTimes(1);
  });

  it('keeps the session on a transport error', async () => {
    const { session } = load();
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    (global.fetch as jest.Mock).mockRejectedValue(new Error('offline'));
    await expect(session.refreshSession()).resolves.toBe(false);
    expect(session.hasSession()).toBe(true);
  });

  it('shares a single in-flight refresh across concurrent callers', async () => {
    const { session } = load();
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    let resolveFetch: (r: Response) => void = () => undefined;
    (global.fetch as jest.Mock).mockReturnValue(
      new Promise<Response>((r) => {
        resolveFetch = r;
      }),
    );
    const p1 = session.refreshSession();
    const p2 = session.refreshSession();
    expect(p1).toBe(p2);
    resolveFetch(okJson({ token: 'a2', refreshToken: 'r2', expiresIn: 900 }));
    await Promise.all([p1, p2]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('a renewal still under way at a sign-out', () => {
  const renewed = { token: 'a2', refreshToken: 'r2', expiresIn: 900 };

  /** Starts a renewal of the session r and hands out its answer. */
  async function renewing(session: ReturnType<typeof load>['session']) {
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    let answer: (r: unknown) => void = () => undefined;
    (global.fetch as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const renewal = session.refreshSession();
    await new Promise((resolve) => setImmediate(resolve));
    return { renewal, answer };
  }

  it('never brings the session back', async () => {
    const { session, store } = load();
    const onRenew = jest.fn();
    session.setOnRenew(onRenew);
    const { renewal, answer } = await renewing(session);
    await session.clearSession();
    store.setItemAsync.mockClear();
    answer(okJson(renewed));
    await expect(renewal).resolves.toBe(false);
    expect(session.hasSession()).toBe(false);
    expect(store.setItemAsync).not.toHaveBeenCalled();
    expect(onRenew).not.toHaveBeenCalled();
  });

  it.each([
    ['the new tokens', okJson(renewed)],
    ['a refusal', { ok: false, status: 401, json: async () => null } as Response],
  ])('leaves the next sign-in alone when it brings %s', async (_name, reply) => {
    const { session } = load();
    const onLogout = jest.fn();
    session.setOnLogout(onLogout);
    const { renewal, answer } = await renewing(session);
    await session.clearSession();
    await session.setSession({ token: 'b', refreshToken: 'rb', expiresIn: 0 });
    // The next session renews on its own, never through the renewal before.
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      okJson({ token: 'b2', refreshToken: 'rb2', expiresIn: 900 }),
    );
    await expect(session.refreshSession()).resolves.toBe(true);
    answer(reply);
    await expect(renewal).resolves.toBe(false);
    expect(session.getRefreshToken()).toBe('rb2');
    expect(onLogout).not.toHaveBeenCalled();
  });

  it('removes what the renewal is just writing to the keychain', async () => {
    const { session, store } = load();
    const onRenew = jest.fn();
    session.setOnRenew(onRenew);
    const { renewal, answer } = await renewing(session);
    const order: string[] = [];
    let written: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => (written = resolve));
    store.setItemAsync.mockImplementation(async (key: string) => {
      await slow;
      order.push(`set ${key}`);
    });
    store.deleteItemAsync.mockImplementation(async (key: string) => {
      order.push(`delete ${key}`);
    });
    answer(okJson(renewed));
    await new Promise((resolve) => setImmediate(resolve));
    const signedOut = session.clearSession();
    expect(session.hasSession()).toBe(false);
    written();
    await Promise.all([signedOut, renewal]);
    expect(order.slice(-3).every((step) => step.startsWith('delete'))).toBe(true);
    expect(onRenew).not.toHaveBeenCalled();
  });

  it('ignores the stored tokens when a sign-in came first', async () => {
    const { session, store } = load();
    store.getItemAsync.mockResolvedValue('old');
    const loading = session.loadSession();
    await session.setSession({ token: 'b', refreshToken: 'rb', expiresIn: 900 });
    await expect(loading).resolves.toBe(true);
    expect(session.getRefreshToken()).toBe('rb');
  });
});

describe('tokens for one session only', () => {
  it('stores replaced tokens only for the session that asked', async () => {
    const { session } = load();
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 900 });
    const asked = session.sessionEpoch();
    await expect(
      session.replaceTokens({ token: 'a2', refreshToken: 'r2', expiresIn: 900 }, asked),
    ).resolves.toBe(true);
    await session.clearSession();
    await expect(
      session.replaceTokens({ token: 'a3', refreshToken: 'r3', expiresIn: 900 }, asked),
    ).resolves.toBe(false);
    expect(session.hasSession()).toBe(false);
  });

  it('hands a sign-out the tokens the server still takes', async () => {
    const { session } = load();
    await expect(session.farewellTokens()).resolves.toBeNull();
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 900 });
    await expect(session.farewellTokens()).resolves.toMatchObject({
      token: 'a',
      refreshToken: 'r',
    });
    // Expired: they have to be renewed first.
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    await expect(session.farewellTokens()).resolves.toBeNull();
    // The answer of a renewal under way, null for a refusal.
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(okJson({ token: 'a2', refreshToken: 'r2', expiresIn: 900 }))
      .mockResolvedValueOnce({ ok: false, status: 401 } as Response);
    const renewed = session.refreshSession();
    await expect(session.farewellTokens()).resolves.toMatchObject({ refreshToken: 'r2' });
    await renewed;
    const refused = session.refreshSession();
    await expect(session.farewellTokens()).resolves.toBeNull();
    await refused;
  });
});

describe('a keychain that fails', () => {
  const broken = (): Promise<never> => Promise.reject(new Error('keychain'));
  const flag = (): string | undefined => mockStorage.get('ev_signed_out');

  beforeEach(() => {
    jest.useFakeTimers();
    mockStorage.clear();
  });
  afterEach(() => jest.useRealTimers());

  it('leads to the sign-in at the start and keeps what it holds', async () => {
    const { session, store } = load();
    store.getItemAsync.mockImplementation(broken);
    await expect(session.loadSession()).resolves.toBe(false);
    expect(store.deleteItemAsync).not.toHaveBeenCalled();
  });

  it('keeps renewed tokens in memory and writes them once it works', async () => {
    const { session, store } = load();
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    store.setItemAsync.mockClear().mockImplementation(broken);
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      okJson({ token: 'a2', refreshToken: 'r2', expiresIn: 900 }),
    );
    await expect(session.refreshSession()).resolves.toBe(true);
    expect(session.getAccessToken()).toBe('a2');

    // Still locked at the first retry.
    await jest.advanceTimersByTimeAsync(1_000);
    store.setItemAsync.mockClear().mockResolvedValue(undefined);
    await jest.advanceTimersByTimeAsync(5_000);
    expect(store.setItemAsync).toHaveBeenCalledWith('ev_refresh_token', 'r2', expect.anything());
    store.setItemAsync.mockClear();
    await jest.advanceTimersByTimeAsync(300_000);
    expect(store.setItemAsync).not.toHaveBeenCalled();
  });

  it('signs out all the same, tries the delete again, and never signs in with the leftovers', async () => {
    const { session, store } = load();
    const onLogout = jest.fn();
    session.setOnLogout(onLogout);
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 0 });
    store.deleteItemAsync.mockImplementation(broken);
    // The refusal of the server runs the whole sign-out.
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false, status: 401 } as Response);
    await expect(session.refreshSession()).resolves.toBe(false);
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(session.hasSession()).toBe(false);
    expect(flag()).toBe('1');

    // The app starts again before the delete worked.
    const next = load();
    next.store.getItemAsync.mockResolvedValue('leftover');
    next.store.deleteItemAsync.mockImplementation(broken);
    await expect(next.session.loadSession()).resolves.toBe(false);
    next.store.deleteItemAsync.mockResolvedValue(undefined);
    await jest.advanceTimersByTimeAsync(1_000);
    expect(flag()).toBeUndefined();
  });

  it('forgets the note of a failed delete with the next sign-in', async () => {
    const { session, store } = load();
    store.deleteItemAsync.mockImplementation(broken);
    await session.clearSession();
    expect(flag()).toBe('1');
    await session.setSession({ token: 'b', refreshToken: 'rb', expiresIn: 900 });
    expect(flag()).toBeUndefined();
  });

  it('signs out in memory when no storage works at all', async () => {
    const { session, store } = load();
    await session.setSession({ token: 'a', refreshToken: 'r', expiresIn: 900 });
    store.deleteItemAsync.mockImplementation(broken);
    const set = jest.spyOn(mockStorage, 'set').mockImplementation(() => {
      throw new Error('storage');
    });
    await session.clearSession();
    expect(session.hasSession()).toBe(false);
    set.mockRestore();
    // A sign-in does not depend on it either.
    const remove = jest.spyOn(mockStorage, 'delete').mockImplementation(() => {
      throw new Error('storage');
    });
    await session.setSession({ token: 'b', refreshToken: 'rb', expiresIn: 900 });
    expect(session.getAccessToken()).toBe('b');
    remove.mockRestore();
  });
});
