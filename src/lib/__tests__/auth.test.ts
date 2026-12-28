// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(async () => undefined),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'when_unlocked_this_device_only',
}));
jest.mock('@/lib/api', () => ({
  ApiError: jest.requireActual<typeof import('@/lib/api')>('@/lib/api').ApiError,
  api: { get: jest.fn(), post: jest.fn(async () => undefined) },
  setOnStepRequired: jest.fn(),
}));
jest.mock('@/lib/device', () => ({
  SECURE_STORE_OPTS: { keychainAccessible: 'when_unlocked_this_device_only' },
}));
jest.mock('@/lib/session', () => {
  let epoch = 0;
  const next = async (): Promise<void> => {
    epoch += 1;
  };
  return {
    sessionEpoch: () => epoch,
    getRefreshToken: jest.fn(() => 'r'),
    farewellTokens: jest.fn(async () => ({ token: 'a', refreshToken: 'r', expiresIn: 0 })),
    loadSession: jest.fn(),
    setSession: jest.fn(next),
    clearSession: jest.fn(next),
    setOnLogout: jest.fn(),
    setOnRenew: jest.fn(),
  };
});
jest.mock('@/lib/push', () => ({
  takePushRegistration: jest.fn(async () => 'push'),
  unregisterPushToken: jest.fn(async () => undefined),
  registerPushToken: jest.fn(async () => undefined),
  forgetPushRegistration: jest.fn(async () => undefined),
}));
jest.mock('@/lib/goodbye', () => ({
  sayGoodbye: jest.fn(async () => undefined),
  sendWaitingGoodbyes: jest.fn(async () => undefined),
}));
jest.mock('@/lib/query', () => ({ queryClient: { clear: jest.fn() } }));
jest.mock('@/lib/account-data', () => ({ sweepAccountDataFiles: jest.fn() }));

type AuthModule = typeof import('@/lib/auth');
type ApiMock = {
  api: { get: jest.Mock; post: jest.Mock };
  setOnStepRequired: jest.Mock;
  ApiError: typeof import('@/lib/api').ApiError;
};
type SessionMock = {
  loadSession: jest.Mock;
  setSession: jest.Mock;
  clearSession: jest.Mock;
  farewellTokens: jest.Mock;
  getRefreshToken: jest.Mock;
  setOnLogout: jest.Mock;
  setOnRenew: jest.Mock;
};
type StoreMock = { getItemAsync: jest.Mock; setItemAsync: jest.Mock };
type PushMock = {
  takePushRegistration: jest.Mock;
  unregisterPushToken: jest.Mock;
  registerPushToken: jest.Mock;
  forgetPushRegistration: jest.Mock;
};
type QueryMock = { queryClient: { clear: jest.Mock } };

interface Loaded {
  auth: AuthModule;
  api: ApiMock['api'];
  apiModule: ApiMock;
  session: SessionMock;
  store: StoreMock;
  push: PushMock;
  queryClient: QueryMock['queryClient'];
  goodbye: { sayGoodbye: jest.Mock; sendWaitingGoodbyes: jest.Mock };
  sweep: jest.Mock;
}

function load(): Loaded {
  let out = {} as Loaded;
  jest.isolateModules(() => {
    out = {
      auth: require('@/lib/auth'),
      api: (require('@/lib/api') as ApiMock).api,
      apiModule: require('@/lib/api') as ApiMock,
      session: require('@/lib/session') as SessionMock,
      store: require('expo-secure-store') as StoreMock,
      push: require('@/lib/push') as PushMock,
      goodbye: require('@/lib/goodbye') as Loaded['goodbye'],
      queryClient: (require('@/lib/query') as QueryMock).queryClient,
      sweep: (require('@/lib/account-data') as { sweepAccountDataFiles: jest.Mock })
        .sweepAccountDataFiles,
    };
  });
  return out;
}

const driver = {
  id: '1',
  firstName: 'A',
  lastName: 'B',
  email: 'a@b.com',
  phone: null,
  language: 'en',
  timezone: 'UTC',
  themePreference: 'system',
  distanceUnit: 'mi',
  emailVerified: true,
};
const authSuccess = { driver, token: 't', refreshToken: 'r', expiresIn: 900 };

describe('hydrate', () => {
  it('registers the logout callback that resets the store', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(false);
    m.store.getItemAsync.mockResolvedValue('0');
    await m.auth.useAuth.getState().hydrate();
    const onLogout = m.session.setOnLogout.mock.calls[0][0] as () => void;
    onLogout();
    expect(m.auth.useAuth.getState().status).toBe('unauthenticated');
    expect(m.queryClient.clear).toHaveBeenCalled();
  });

  it('registers the push token again after every renewal, without a prompt', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(false);
    m.store.getItemAsync.mockResolvedValue('0');
    await m.auth.useAuth.getState().hydrate();
    const onRenew = m.session.setOnRenew.mock.calls[0][0] as () => void;
    m.push.registerPushToken.mockRejectedValueOnce(new Error('push down'));
    expect(() => onRenew()).not.toThrow();
    expect(m.push.registerPushToken).toHaveBeenCalledWith({ force: true, askPermission: false });
  });

  it('sends the goodbyes of the last start and locks when the choice cannot be read', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(true);
    m.store.getItemAsync.mockRejectedValue(new Error('keychain'));
    m.api.get.mockResolvedValue(driver);
    await m.auth.useAuth.getState().hydrate();
    expect(m.goodbye.sendWaitingGoodbyes).toHaveBeenCalled();
    expect(m.auth.useAuth.getState()).toMatchObject({ status: 'authenticated', locked: true });
  });

  it('stays unauthenticated when no session is restored', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(false);
    m.store.getItemAsync.mockResolvedValue('1');
    await m.auth.useAuth.getState().hydrate();
    expect(m.auth.useAuth.getState().status).toBe('unauthenticated');
    expect(m.auth.useAuth.getState().biometricEnabled).toBe(true);
  });

  it('authenticates and locks when biometrics are enabled', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(true);
    m.store.getItemAsync.mockResolvedValue('1');
    m.api.get.mockResolvedValue(driver);
    await m.auth.useAuth.getState().hydrate();
    const s = m.auth.useAuth.getState();
    expect(s.status).toBe('authenticated');
    expect(s.locked).toBe(true);
  });

  it('signs out when the server refuses the session (401 after the renewal)', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(true);
    m.store.getItemAsync.mockResolvedValue('0');
    m.api.get.mockRejectedValue(new m.apiModule.ApiError(401, { code: 'UNAUTHORIZED' }));
    await m.auth.useAuth.getState().hydrate();
    expect(m.session.clearSession).toHaveBeenCalled();
    expect(m.auth.useAuth.getState().status).toBe('unauthenticated');
  });

  it.each([
    ['no network', 0, { code: 'NETWORK_ERROR' }],
    ['a gateway error', 502, '<html></html>'],
    ['a server error', 500, { code: 'INTERNAL_ERROR' }],
    ['a rate limit', 429, { code: 'RATE_LIMITED' }],
  ])('stays signed in on %s, behind the biometric lock', async (_name, status, body) => {
    const m = load();
    m.session.loadSession.mockResolvedValue(true);
    m.store.getItemAsync.mockResolvedValue('1');
    m.api.get.mockRejectedValue(new m.apiModule.ApiError(status, body));
    await m.auth.useAuth.getState().hydrate();
    expect(m.session.clearSession).not.toHaveBeenCalled();
    expect(m.auth.useAuth.getState()).toMatchObject({
      status: 'authenticated',
      driver: null,
      legal: 'clear',
      locked: true,
    });
    // The profile arrives with the connection and never locks the app again.
    m.auth.useAuth.getState().unlock();
    m.api.get.mockResolvedValue(driver);
    await m.auth.useAuth.getState().loadProfile();
    expect(m.auth.useAuth.getState()).toMatchObject({ driver, locked: false });
  });

  it('opens without the profile when the server does not answer in time', async () => {
    jest.useFakeTimers();
    const m = load();
    m.session.loadSession.mockResolvedValue(true);
    m.store.getItemAsync.mockResolvedValue('0');
    let answer: (d: unknown) => void = () => undefined;
    m.api.get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const started = m.auth.useAuth.getState().hydrate();
    await jest.advanceTimersByTimeAsync(m.auth.OPEN_WITHOUT_PROFILE_MS);
    await started;
    jest.useRealTimers();
    expect(m.auth.useAuth.getState()).toMatchObject({ status: 'authenticated', driver: null });
    answer(driver);
    await new Promise((resolve) => setImmediate(resolve));
    expect(m.auth.useAuth.getState().driver).toEqual(driver);
  });

  it.each(['answer', 'refusal'])(
    'drops a late %s of the session before the sign-out',
    async (kind) => {
      const m = load();
      m.session.loadSession.mockResolvedValue(true);
      let settle: () => void = () => undefined;
      m.api.get.mockReturnValue(
        new Promise((resolve, reject) => {
          settle = () =>
            kind === 'answer' ? resolve(driver) : reject(new m.apiModule.ApiError(401, null));
        }),
      );
      const loading = m.auth.useAuth.getState().loadProfile();
      await m.auth.useAuth.getState().logout();
      m.session.clearSession.mockClear();
      settle();
      await loading;
      expect(m.auth.useAuth.getState()).toMatchObject({ status: 'unauthenticated', driver: null });
      expect(m.session.clearSession).not.toHaveBeenCalled();
    },
  );
});

describe('an email address nobody confirmed', () => {
  it('shows the step on the refusal of the API, until the profile says it is confirmed', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(false);
    m.store.getItemAsync.mockResolvedValue(null);
    await m.auth.useAuth.getState().hydrate();
    const required = m.apiModule.setOnStepRequired.mock.calls[0][0] as (step: string) => void;
    m.auth.useAuth.setState({ status: 'authenticated' });
    required('EMAIL_NOT_VERIFIED');
    expect(m.auth.useAuth.getState().emailUnconfirmed).toBe(true);

    m.api.get.mockResolvedValue({ ...driver, emailVerified: false });
    await m.auth.useAuth.getState().loadProfile();
    expect(m.auth.useAuth.getState().emailUnconfirmed).toBe(true);
    m.api.get.mockResolvedValue(driver);
    await m.auth.useAuth.getState().loadProfile();
    expect(m.auth.useAuth.getState().emailUnconfirmed).toBe(false);
  });

  it('never stops an account the API serves unconfirmed', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(true);
    m.store.getItemAsync.mockResolvedValue('0');
    m.api.get.mockResolvedValue({ ...driver, emailVerified: false });
    await m.auth.useAuth.getState().hydrate();
    expect(m.auth.useAuth.getState().emailUnconfirmed).toBe(false);
  });
});

describe('login', () => {
  it('returns the MFA challenge without starting a session', async () => {
    const m = load();
    const challenge = { mfaRequired: true, mfaMethod: 'totp', mfaToken: 'mt' };
    m.api.post.mockResolvedValue(challenge);
    const result = await m.auth.useAuth.getState().login('a@b.com', 'pw');
    expect(result).toBe(challenge);
    expect(m.session.setSession).not.toHaveBeenCalled();
    expect(m.auth.useAuth.getState().status).toBe('loading');
  });

  it('starts a session on a direct success', async () => {
    const m = load();
    m.api.post.mockResolvedValue(authSuccess);
    await m.auth.useAuth.getState().login('a@b.com', 'pw');
    expect(m.session.setSession).toHaveBeenCalledWith({
      token: 't',
      refreshToken: 'r',
      expiresIn: 900,
    });
    expect(m.auth.useAuth.getState().status).toBe('authenticated');
    // The API deleted the push tokens when it ended the earlier sessions.
    expect(m.push.forgetPushRegistration).toHaveBeenCalled();
  });

  it('still signs in when forgetting the push registration fails', async () => {
    const m = load();
    m.api.post.mockResolvedValue(authSuccess);
    m.push.forgetPushRegistration.mockRejectedValueOnce(new Error('keychain'));
    await m.auth.useAuth.getState().login('a@b.com', 'pw');
    expect(m.auth.useAuth.getState().status).toBe('authenticated');
  });
});

describe('register', () => {
  it('signs nobody in: the driver verifies the email, then signs in', async () => {
    const m = load();
    m.api.post.mockResolvedValue({ success: true });
    await m.auth.useAuth.getState().register({
      firstName: 'A',
      lastName: 'B',
      email: 'a@b.com',
      password: 'pw',
    });
    expect(m.auth.useAuth.getState().status).toBe('loading');
    expect(m.session.setSession).not.toHaveBeenCalled();
  });
});

// The API checks device attestation on these pre-auth routes when it is enabled
// (403 ATTESTATION_FAILED without it), so each call must request the header.
describe('attested pre-auth calls', () => {
  it('login sends attestation without a session', async () => {
    const m = load();
    m.api.post.mockResolvedValue(authSuccess);
    await m.auth.useAuth.getState().login('a@b.com', 'pw');
    expect(m.api.post).toHaveBeenCalledWith(
      '/v1/portal/auth/login',
      { email: 'a@b.com', password: 'pw' },
      { auth: false, attest: true },
    );
  });

  it('register sends attestation without a session', async () => {
    const m = load();
    m.api.post.mockResolvedValue({ success: true });
    const input = { firstName: 'A', lastName: 'B', email: 'a@b.com', password: 'pw' };
    await m.auth.useAuth.getState().register(input);
    expect(m.api.post).toHaveBeenCalledWith('/v1/portal/auth/register', input, {
      auth: false,
      attest: true,
    });
  });

  it('resetPassword sends the token and password with attestation', async () => {
    const m = load();
    m.api.post.mockResolvedValue({ success: true });
    await m.auth.resetPassword('tok', 'NewPassword123');
    expect(m.api.post).toHaveBeenCalledWith(
      '/v1/portal/auth/reset-password',
      { token: 'tok', password: 'NewPassword123' },
      { auth: false, attest: true },
    );
  });

  it('resetPassword passes an API error to the screen', async () => {
    const m = load();
    const err = new Error('Device attestation failed');
    m.api.post.mockRejectedValue(err);
    await expect(m.auth.resetPassword('tok', 'NewPassword123')).rejects.toBe(err);
  });
});

describe('verifyMfa', () => {
  it('starts a session and clears the pending challenge', async () => {
    const m = load();
    m.auth.useAuth.getState().setMfaPending({ mfaToken: 'mt', method: 'totp' });
    m.api.post.mockResolvedValue(authSuccess);
    await m.auth.useAuth.getState().verifyMfa('mt', { code: '123456' });
    const s = m.auth.useAuth.getState();
    expect(s.status).toBe('authenticated');
    expect(s.mfaPending).toBeNull();
    expect(m.push.forgetPushRegistration).toHaveBeenCalled();
  });

  it('sends the challenge id of an email or SMS code', async () => {
    const m = load();
    m.api.post.mockResolvedValue({ ...authSuccess, recoveryCodesRemaining: 9 });
    await expect(
      m.auth.useAuth.getState().verifyMfa('mt', { code: '123456', challengeId: 42 }),
    ).resolves.toBe(9);
    expect(m.api.post).toHaveBeenCalledWith(
      '/v1/portal/auth/mfa/verify',
      { mfaToken: 'mt', code: '123456', challengeId: 42 },
      { auth: false },
    );
  });

  it('sends no challenge id for a TOTP code', async () => {
    const m = load();
    m.api.post.mockResolvedValue(authSuccess);
    await m.auth.useAuth.getState().verifyMfa('mt', { code: '123456' });
    expect(m.api.post).toHaveBeenCalledWith(
      '/v1/portal/auth/mfa/verify',
      { mfaToken: 'mt', code: '123456' },
      { auth: false },
    );
  });
});

describe('logout', () => {
  const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

  it('ends the session on the phone and hands the server a goodbye', async () => {
    const m = load();
    await m.auth.useAuth.getState().logout();
    expect(m.session.clearSession).toHaveBeenCalled();
    expect(m.auth.useAuth.getState().status).toBe('unauthenticated');
    expect(m.queryClient.clear).toHaveBeenCalled();
    await settled();
    expect(m.goodbye.sayGoodbye).toHaveBeenCalledWith('r', 'push', {
      token: 'a',
      refreshToken: 'r',
      expiresIn: 0,
    });
  });

  it('never waits for the server', async () => {
    const m = load();
    m.goodbye.sayGoodbye.mockReturnValue(new Promise(() => undefined));
    await m.auth.useAuth.getState().logout();
    expect(m.auth.useAuth.getState().status).toBe('unauthenticated');
  });

  it('says goodbye without the push token when the keychain fails', async () => {
    const m = load();
    m.push.takePushRegistration.mockRejectedValue(new Error('keychain'));
    m.session.farewellTokens.mockResolvedValue(null);
    await m.auth.useAuth.getState().logout();
    await settled();
    expect(m.goodbye.sayGoodbye).toHaveBeenCalledWith('r', null, null);
  });

  it('has no goodbye without a session', async () => {
    const m = load();
    m.session.getRefreshToken.mockReturnValue(null);
    await m.auth.useAuth.getState().logout();
    await settled();
    expect(m.goodbye.sayGoodbye).not.toHaveBeenCalled();
  });

  it('drops the legal check of the session before', async () => {
    const m = load();
    let answer: (d: unknown) => void = () => undefined;
    m.api.get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const checking = m.auth.useAuth.getState().checkLegal();
    await m.auth.useAuth.getState().logout();
    answer(driver);
    await checking;
    expect(m.auth.useAuth.getState().driver).toBeNull();
  });
});

describe('local state actions', () => {
  it('refreshDriver reads the profile, and keeps the one it has when that fails', async () => {
    const m = load();
    const store = m.auth.useAuth;
    store.getState().setDriver(driver);
    m.api.get.mockResolvedValueOnce({ ...driver, firstName: 'New' });
    await store.getState().refreshDriver();
    expect(store.getState().driver?.firstName).toBe('New');
    m.api.get.mockRejectedValueOnce(new Error('down'));
    await store.getState().refreshDriver();
    expect(store.getState().driver?.firstName).toBe('New');
  });

  it('refreshDriver takes the newest of two answers', async () => {
    const m = load();
    const store = m.auth.useAuth;
    store.getState().setDriver(driver);
    m.api.get.mockResolvedValueOnce({ ...driver, firstName: 'Old' });
    m.api.get.mockResolvedValueOnce({ ...driver, firstName: 'New' });
    const { refreshDriver } = store.getState();
    await Promise.all([refreshDriver(), refreshDriver()]);
    expect(store.getState().driver?.firstName).toBe('New');
  });

  it('refreshDriver drops an answer older than a save or a sign-in', async () => {
    const m = load();
    const store = m.auth.useAuth;
    store.getState().setDriver(driver);
    m.api.get.mockResolvedValueOnce({ ...driver, firstName: 'Old' });
    const read = store.getState().refreshDriver();
    store.getState().setDriver({ ...driver, firstName: 'Saved' });
    await read;
    expect(store.getState().driver?.firstName).toBe('Saved');
    m.api.get.mockResolvedValueOnce({ ...driver, firstName: 'Old' });
    const before = store.getState().refreshDriver();
    await m.session.clearSession();
    await before;
    expect(store.getState().driver?.firstName).toBe('Saved');
  });

  it('setDriver replaces the driver', () => {
    const m = load();
    m.auth.useAuth.getState().setDriver(driver);
    expect(m.auth.useAuth.getState().driver).toBe(driver);
  });
  it('lock and unlock toggle the lock flag', () => {
    const m = load();
    m.auth.useAuth.getState().lock();
    expect(m.auth.useAuth.getState().locked).toBe(true);
    m.auth.useAuth.getState().unlock();
    expect(m.auth.useAuth.getState().locked).toBe(false);
  });
  it('setBiometricEnabled persists the flag with hardened options', async () => {
    const m = load();
    await m.auth.useAuth.getState().setBiometricEnabled(true);
    expect(m.store.setItemAsync).toHaveBeenCalledWith('ev_biometric_lock', '1', {
      keychainAccessible: 'when_unlocked_this_device_only',
    });
    expect(m.auth.useAuth.getState().biometricEnabled).toBe(true);
    await m.auth.useAuth.getState().setBiometricEnabled(false);
    expect(m.store.setItemAsync).toHaveBeenLastCalledWith('ev_biometric_lock', '0', {
      keychainAccessible: 'when_unlocked_this_device_only',
    });
  });
  it('setMfaPending stores and clears the challenge', () => {
    const m = load();
    m.auth.useAuth.getState().setMfaPending({ mfaToken: 'mt', method: 'sms' });
    expect(m.auth.useAuth.getState().mfaPending).toEqual({ mfaToken: 'mt', method: 'sms' });
    m.auth.useAuth.getState().setMfaPending(null);
    expect(m.auth.useAuth.getState().mfaPending).toBeNull();
  });
});

const owedTerms = [
  { type: 'terms_of_service', versionId: 'ldv_t2', versionNumber: 2, requirement: 'accept' },
];

describe('legal documents', () => {
  it('starts behind the step when /me lists an owed document', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(true);
    m.store.getItemAsync.mockResolvedValue('0');
    m.api.get.mockResolvedValue({ ...driver, legalOwed: owedTerms });
    await m.auth.useAuth.getState().hydrate();
    expect(m.auth.useAuth.getState()).toMatchObject({ status: 'authenticated', legal: 'owed' });
  });

  it('opens the app when /me owes nothing or predates legal documents', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(true);
    m.store.getItemAsync.mockResolvedValue('0');
    m.api.get.mockResolvedValue({ ...driver, legalOwed: [] });
    await m.auth.useAuth.getState().hydrate();
    expect(m.auth.useAuth.getState().legal).toBe('clear');
    m.api.get.mockResolvedValue(driver);
    await m.auth.useAuth.getState().hydrate();
    expect(m.auth.useAuth.getState().legal).toBe('clear');
  });

  it('keeps the session and shows the retry on 503 LEGAL_ACCEPTANCE_UNAVAILABLE at start', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(true);
    m.store.getItemAsync.mockResolvedValue('1');
    m.api.get.mockRejectedValue(
      new m.apiModule.ApiError(503, { code: 'LEGAL_ACCEPTANCE_UNAVAILABLE' }),
    );
    await m.auth.useAuth.getState().hydrate();
    expect(m.session.clearSession).not.toHaveBeenCalled();
    expect(m.auth.useAuth.getState()).toMatchObject({
      status: 'authenticated',
      legal: 'unavailable',
      locked: true,
      driver: null,
    });
  });

  it('reads /me after a password sign-in and holds the app while a document is owed', async () => {
    const m = load();
    m.api.post.mockResolvedValue(authSuccess);
    m.api.get.mockResolvedValue({ ...driver, firstName: 'Fresh', legalOwed: owedTerms });
    await m.auth.useAuth.getState().login('a@b.com', 'pw');
    expect(m.api.get).toHaveBeenCalledWith('/v1/portal/auth/me');
    const s = m.auth.useAuth.getState();
    expect(s).toMatchObject({ status: 'authenticated', legal: 'owed' });
    expect(s.driver?.firstName).toBe('Fresh');
  });

  it('reads /me after an MFA sign-in', async () => {
    const m = load();
    m.api.post.mockResolvedValue(authSuccess);
    m.api.get.mockResolvedValue({ ...driver, legalOwed: owedTerms });
    await m.auth.useAuth.getState().verifyMfa('mt', { code: '123456' });
    expect(m.auth.useAuth.getState().legal).toBe('owed');
  });

  it('fails closed when /me cannot be read after sign-in', async () => {
    const m = load();
    m.api.post.mockResolvedValue(authSuccess);
    m.api.get.mockRejectedValue(new Error('network'));
    await m.auth.useAuth.getState().login('a@b.com', 'pw');
    const s = m.auth.useAuth.getState();
    expect(s).toMatchObject({ status: 'authenticated', legal: 'unavailable' });
    // The sign-in reply's driver stands in for the profile.
    expect(s.driver).toBe(driver);
  });

  it('checkLegal clears the gate once nothing is owed and keeps the driver on a failure', async () => {
    const m = load();
    m.auth.useAuth.setState({ status: 'authenticated', driver, legal: 'owed' });
    m.api.get.mockResolvedValueOnce({ ...driver, legalOwed: [] });
    await m.auth.useAuth.getState().checkLegal();
    expect(m.auth.useAuth.getState().legal).toBe('clear');
    m.api.get.mockRejectedValueOnce(new Error('down'));
    await m.auth.useAuth.getState().checkLegal();
    expect(m.auth.useAuth.getState()).toMatchObject({ legal: 'unavailable', driver });
  });

  it('shows the step again when any request answers 403 LEGAL_ACCEPTANCE_REQUIRED', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(false);
    m.store.getItemAsync.mockResolvedValue('0');
    await m.auth.useAuth.getState().hydrate();
    const required = m.apiModule.setOnStepRequired.mock.calls[0][0] as (step: string) => void;
    const onLegal = (): void => required('LEGAL_ACCEPTANCE_REQUIRED');
    // Signed out: nothing to show.
    onLegal();
    expect(m.auth.useAuth.getState().legal).toBe('clear');
    m.auth.useAuth.setState({ status: 'authenticated', legal: 'clear' });
    onLegal();
    expect(m.auth.useAuth.getState().legal).toBe('owed');
  });

  it('the logout callback and logout reset the gate', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(false);
    m.store.getItemAsync.mockResolvedValue('0');
    await m.auth.useAuth.getState().hydrate();
    m.auth.useAuth.setState({ status: 'authenticated', legal: 'owed' });
    (m.session.setOnLogout.mock.calls[0][0] as () => void)();
    expect(m.auth.useAuth.getState().legal).toBe('clear');
    m.auth.useAuth.setState({ status: 'authenticated', legal: 'owed' });
    await m.auth.useAuth.getState().logout();
    expect(m.auth.useAuth.getState().legal).toBe('clear');
  });

  it('register sends the legal answers', async () => {
    const m = load();
    m.api.post.mockResolvedValue({ success: true });
    const input = {
      firstName: 'A',
      lastName: 'B',
      email: 'a@b.com',
      password: 'pw',
      legalAcceptances: [{ documentKey: 'terms_of_service', versionId: 'ldv_t2' }],
    };
    await m.auth.useAuth.getState().register(input);
    expect(m.api.post).toHaveBeenCalledWith('/v1/portal/auth/register', input, {
      auth: false,
      attest: true,
    });
  });
});

describe('endLocalSession', () => {
  it('clears the tokens, the push record and the caches without a logout call', async () => {
    const m = load();
    m.auth.useAuth.setState({ status: 'authenticated', driver, legal: 'owed' });
    await m.auth.useAuth.getState().endLocalSession();
    expect(m.api.post).not.toHaveBeenCalled();
    expect(m.session.clearSession).toHaveBeenCalled();
    expect(m.push.forgetPushRegistration).toHaveBeenCalled();
    expect(m.queryClient.clear).toHaveBeenCalled();
    expect(m.auth.useAuth.getState()).toMatchObject({
      status: 'unauthenticated',
      driver: null,
      legal: 'clear',
    });
  });

  it('still signs out when the push record cannot be removed', async () => {
    const m = load();
    m.push.forgetPushRegistration.mockRejectedValueOnce(new Error('keychain'));
    await m.auth.useAuth.getState().endLocalSession();
    expect(m.auth.useAuth.getState().status).toBe('unauthenticated');
  });
});

describe('data export leftovers', () => {
  it('are swept at app start, on sign-out and after the account is deleted', async () => {
    const m = load();
    m.session.loadSession.mockResolvedValue(false);
    m.store.getItemAsync.mockResolvedValue('0');
    await m.auth.useAuth.getState().hydrate();
    expect(m.sweep).toHaveBeenCalledTimes(1);
    await m.auth.useAuth.getState().logout();
    expect(m.sweep).toHaveBeenCalledTimes(2);
    await m.auth.useAuth.getState().endLocalSession();
    expect(m.sweep).toHaveBeenCalledTimes(3);
  });
});
