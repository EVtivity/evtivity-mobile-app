// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Driver A signs out and driver B signs in on the same phone while requests of
// A are under way. Nothing of A reaches B: no request goes out with B's token,
// no token of A is stored, no answer ends B's session. The real api.ts,
// session.ts and auth.ts run; only the network and the keychain are stand-ins.

const mockKeychain = new Map<string, string>();

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockKeychain.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => void mockKeychain.set(key, value)),
  deleteItemAsync: jest.fn(async (key: string) => void mockKeychain.delete(key)),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'when_unlocked_this_device_only',
}));
jest.mock('@/lib/config', () => ({ API_BASE_URL: 'http://api.test' }));
jest.mock('@/lib/device', () => ({
  deviceHeaders: jest.fn(async () => ({ 'X-Client': 'mobile' })),
  SECURE_STORE_OPTS: {},
}));
jest.mock('@/lib/attestation', () => ({ getAttestationHeaders: jest.fn(async () => ({})) }));
jest.mock('@/lib/push', () => ({
  forgetPushRegistration: jest.fn(async () => undefined),
  registerPushToken: jest.fn(async () => undefined),
  takePushRegistration: jest.fn(async () => null),
  unregisterPushToken: jest.fn(async () => undefined),
}));
jest.mock('@/lib/query', () => ({ queryClient: { clear: jest.fn() } }));
jest.mock('@/lib/account-data', () => ({ sweepAccountDataFiles: jest.fn() }));

import { api, authorizedTransfer } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { getRefreshToken, refreshSession, setSession } from '@/lib/session';

interface Call {
  path: string;
  auth: string | undefined;
  body: unknown;
  answer: (status: number, body: unknown) => void;
}

let calls: Call[] = [];
const tick = async (): Promise<void> => {
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve));
};
const to = (path: string): Call[] => calls.filter((c) => c.path === path);
const one = (path: string): Call => {
  const [call] = to(path);
  if (call == null) throw new Error(`no request to ${path}`);
  return call;
};

const REFRESH = '/v1/portal/auth/refresh';
const LOGOUT = '/v1/portal/auth/logout';
const SIGNED_OUT = { status: 401, code: 'UNAUTHORIZED' };
const A2 = { token: 'A2', refreshToken: 'rA2', expiresIn: 900 };

beforeEach(async () => {
  calls = [];
  (global as unknown as { fetch: unknown }).fetch = (url: string, init: RequestInit) =>
    new Promise((resolve) => {
      calls.push({
        path: url.replace('http://api.test', ''),
        auth: (init.headers as Record<string, string>).Authorization,
        body: init.body != null ? JSON.parse(init.body as string) : undefined,
        answer: (status, body) =>
          resolve({
            ok: status < 300,
            status,
            headers: { get: () => null },
            text: async () => JSON.stringify(body),
            json: async () => body,
          }),
      });
    });
});

// No request is left waiting for its time limit, and no goodbye for a later test.
async function answerAll(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    calls.forEach((c) => c.answer(401, {}));
    await tick();
  }
}
afterEach(answerAll);

const signInA = (expiresIn = 900): Promise<void> =>
  setSession({ token: 'A', refreshToken: 'rA', expiresIn });

/** A signs out, B signs in. */
async function changeDriver(): Promise<void> {
  await useAuth.getState().logout();
  await setSession({ token: 'B', refreshToken: 'rB', expiresIn: 900 });
}

async function expectOnlyB(): Promise<void> {
  await tick();
  expect(getRefreshToken()).toBe('rB');
  expect(mockKeychain.get('ev_refresh_token')).toBe('rB');
  expect(calls.filter((c) => c.auth === 'Bearer B')).toEqual([]);
}

it('ends a request under way, whatever its answer is, and never sends it again', async () => {
  for (const status of [200, 401, 502]) {
    calls = [];
    await signInA();
    const request = expect(api.get('/v1/sessions')).rejects.toMatchObject(SIGNED_OUT);
    await tick();
    await changeDriver();
    one('/v1/sessions').answer(status, {});
    await request;
    expect(to('/v1/sessions')).toHaveLength(1);
    expect(to(REFRESH)).toHaveLength(0);
    await expectOnlyB();
    await answerAll();
  }
});

it('ends a request that waits for a renewal, and the renewed session on the server', async () => {
  await signInA(0);
  const request = expect(api.post('/v1/start', {})).rejects.toMatchObject(SIGNED_OUT);
  await tick();
  await changeDriver();
  expect(to(LOGOUT)).toHaveLength(0);
  one(REFRESH).answer(200, A2);
  await request;
  await tick();
  expect(to('/v1/start')).toHaveLength(0);
  // The goodbye takes the renewal's tokens: the old ones no longer count.
  expect(to(REFRESH)).toHaveLength(1);
  expect(one(LOGOUT)).toMatchObject({ auth: 'Bearer A2', body: { refreshToken: 'rA2' } });
  await expectOnlyB();
});

it('ends a request whose 401 is being renewed', async () => {
  await signInA();
  const request = expect(api.get('/v1/sessions')).rejects.toMatchObject(SIGNED_OUT);
  await tick();
  one('/v1/sessions').answer(401, {});
  await tick();
  await changeDriver();
  one(REFRESH).answer(401, { code: 'INVALID_REFRESH_TOKEN' });
  await request;
  await tick();
  expect(to(LOGOUT)).toHaveLength(0);
  expect(to('/v1/sessions')).toHaveLength(1);
  await expectOnlyB();
});

it('keeps the tokens of a password change from the next driver', async () => {
  await signInA();
  const change = expect(
    api.patch('/v1/password', {}, { renewsSession: true }),
  ).rejects.toMatchObject(SIGNED_OUT);
  await tick();
  await changeDriver();
  one('/v1/password').answer(200, A2);
  await change;
  await expectOnlyB();
});

it('keeps a downloaded file from the next driver', async () => {
  await signInA();
  let done: (file: string) => void = () => undefined;
  const transfer = jest.fn(() => new Promise<string>((resolve) => (done = resolve)));
  const file = expect(authorizedTransfer(transfer)).rejects.toMatchObject(SIGNED_OUT);
  await tick();
  await changeDriver();
  done('invoice.pdf');
  await file;
  expect(transfer).toHaveBeenCalledTimes(1);
  await expectOnlyB();
});

it('ends a sign-out with an expired token through one renewal of its own', async () => {
  await signInA(0);
  await changeDriver();
  await tick();
  one(REFRESH).answer(200, A2);
  await tick();
  expect(one(LOGOUT)).toMatchObject({ auth: 'Bearer A2', body: { refreshToken: 'rA2' } });
  await expectOnlyB();
});

it('keeps the new tokens of a password change when a renewal of the old ones is refused', async () => {
  await signInA();
  const change = api.patch('/v1/password', {}, { renewsSession: true });
  await tick();
  const renewal = refreshSession();
  await tick();
  one('/v1/password').answer(200, A2);
  await change;
  one(REFRESH).answer(401, { code: 'INVALID_REFRESH_TOKEN' });
  await expect(renewal).resolves.toBe(true);
  expect(getRefreshToken()).toBe('rA2');
});

it('ends a password change whose new tokens are being stored at the sign-out', async () => {
  await signInA();
  const change = expect(
    api.patch('/v1/password', {}, { renewsSession: true }),
  ).rejects.toMatchObject(SIGNED_OUT);
  await tick();
  const store = jest.requireMock<{ setItemAsync: jest.Mock }>('expo-secure-store');
  let written: () => void = () => undefined;
  const slow = new Promise<void>((resolve) => (written = resolve));
  store.setItemAsync.mockImplementationOnce(() => slow);
  one('/v1/password').answer(200, A2);
  await tick();
  const changing = changeDriver();
  written();
  await changing;
  await change;
  await expectOnlyB();
});
