// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import { api, ApiError, setOnStepRequired } from './api';
import { SECURE_STORE_OPTS } from './device';
import {
  loadSession,
  setSession,
  clearSession,
  farewellTokens,
  getRefreshToken,
  sessionEpoch,
  setOnLogout,
  setOnRenew,
} from './session';
import { forgetPushRegistration, registerPushToken, takePushRegistration } from './push';
import { sayGoodbye, sendWaitingGoodbyes } from './goodbye';
import { queryClient } from './query';
import { sweepAccountDataFiles } from './account-data';
import type { AuthSuccess, Driver, LoginResult } from './types';
import {
  isLegalUnavailable,
  legalGateFromMe,
  type LegalDocumentKey,
  type LegalGateState,
} from './legal';
import { isMfaRequired } from './types';

const BIOMETRIC_PREF_KEY = 'ev_biometric_lock';

// How long the start waits for the profile before the app opens without it.
export const OPEN_WITHOUT_PROFILE_MS = 6_000;

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

// Carries the short-lived MFA token between the login screen and the verify
// screen in memory, so it never lands in navigation params or a deep link.
// challengeId names the email or SMS code the API sent (TOTP has none); the API
// checks an email or SMS code only with it, and a resend replaces it.
interface MfaPending {
  mfaToken: string;
  method: string;
  challengeId?: number;
  /** Where the verification code went, masked. */
  sentTo?: string;
}

/** The code of the driver's method, or a recovery code, which works once. */
export type MfaProof = { code: string; challengeId?: number } | { recoveryCode: string };

interface AuthState {
  status: AuthStatus;
  driver: Driver | null;
  // True when a session exists but the app is waiting for a biometric unlock.
  locked: boolean;
  biometricEnabled: boolean;
  mfaPending: MfaPending | null;
  // What the signed-in driver owes on the legal documents. Anything but clear
  // keeps the app behind the acceptance step (or its retry, when unavailable).
  legal: LegalGateState;
  // The API refuses everything until the driver confirms the email address. Set
  // by its refusal only: an account the operator made works unconfirmed.
  emailUnconfirmed: boolean;

  hydrate: () => Promise<void>;
  // Reads the profile of the restored session (at the start, and again while
  // the app is open without one). Only a refusal of the server signs out.
  loadProfile: () => Promise<void>;
  login: (email: string, password: string) => Promise<LoginResult>;
  register: (input: {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    /** The app language the visitor registers in (the new account's language). */
    language?: string;
    /** The current version of every document a new account owes (GET /v1/portal/legal/current). */
    legalAcceptances?: { documentKey: LegalDocumentKey; versionId: string }[];
  }) => Promise<void>;
  // Resolves with the recovery codes left after a sign-in with one, else null.
  verifyMfa: (mfaToken: string, proof: MfaProof) => Promise<number | null>;
  logout: () => Promise<void>;
  // Reads GET /v1/portal/auth/me again: the profile and what is owed.
  checkLegal: () => Promise<void>;
  // Ends the session on this device only, for a session the server already
  // ended (the account was deleted): no logout call, tokens and caches cleared.
  endLocalSession: () => Promise<void>;
  setDriver: (driver: Driver) => void;
  // Reads the profile again for its form. A failed read keeps the one the app has.
  refreshDriver: () => Promise<void>;
  lock: () => void;
  unlock: () => void;
  setBiometricEnabled: (on: boolean) => Promise<void>;
  setMfaPending: (pending: MfaPending | null) => void;
}

// A new sign-in. The API deletes a driver's push tokens whenever it ends the
// driver's sessions, so forget the registered token: the root layout registers
// it again once the store is authenticated.
async function applySession(success: AuthSuccess): Promise<void> {
  await setSession({
    token: success.token,
    refreshToken: success.refreshToken,
    expiresIn: success.expiresIn,
  });
  try {
    await forgetPushRegistration();
  } catch {
    // Fail-soft: the sign-in stands; the token is posted on the next renewal.
  }
}

// Re-registers the push token after a session renewal, without a permission
// prompt (the renewal runs in the middle of a request). The token may be gone
// server-side while this session lives: the API drops a token Expo reports as
// not registered. The API upserts the token, so the repeat is harmless.
function reRegisterPushAfterRenewal(): void {
  void registerPushToken({ force: true, askPermission: false }).catch(() => undefined);
}

// Tells the server about a sign-out, with the tokens the phone forgets, now or
// once it can be reached (goodbye.ts).
async function endServerSession(
  refreshToken: string | null,
  known: ReturnType<typeof farewellTokens>,
): Promise<void> {
  const pushToken = await takePushRegistration().catch(() => null);
  if (refreshToken != null) await sayGoodbye(refreshToken, pushToken, await known);
}

// The profile and the legal state after a sign-in or on demand. A failed read
// (503 LEGAL_ACCEPTANCE_UNAVAILABLE, no network) fails closed: the app stays
// behind the step's retry until the documents can be checked.
async function readMe(): Promise<{ driver: Driver | null; legal: LegalGateState }> {
  try {
    const me = await api.get<Driver>('/v1/portal/auth/me');
    return { driver: me, legal: legalGateFromMe(me) };
  } catch {
    return { driver: null, legal: 'unavailable' };
  }
}

/** The newest `refreshDriver`: an older one that is still on its way does not count. */
let lastRefresh = 0;

export const useAuth = create<AuthState>((set, get) => ({
  status: 'loading',
  driver: null,
  locked: false,
  biometricEnabled: false,
  mfaPending: null,
  legal: 'clear',
  emailUnconfirmed: false,

  hydrate: async () => {
    // A data export left by an app killed while sharing goes at launch.
    sweepAccountDataFiles();
    setOnLogout(() => {
      set({
        status: 'unauthenticated',
        driver: null,
        locked: false,
        legal: 'clear',
        emailUnconfirmed: false,
      });
      // The server ended the session: drop the cached driver queries too.
      queryClient.clear();
    });
    setOnRenew(reRegisterPushAfterRenewal);
    // A renewal published mid-session: any refused request brings the step back.
    setOnStepRequired((step) => {
      if (get().status !== 'authenticated') return;
      set(step === 'EMAIL_NOT_VERIFIED' ? { emailUnconfirmed: true } : { legal: 'owed' });
    });
    // The sign-outs of the last start the server has not heard about.
    void sendWaitingGoodbyes();
    const restored = await loadSession();
    // An unreadable choice locks: the session is there, and the driver can unlock it.
    const choice = await SecureStore.getItemAsync(BIOMETRIC_PREF_KEY).catch(() => '1');
    const biometricEnabled = choice === '1';
    if (!restored) {
      set({ status: 'unauthenticated', driver: null, biometricEnabled });
      return;
    }
    set({ biometricEnabled });
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      get().loadProfile(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, OPEN_WITHOUT_PROFILE_MS);
      }),
    ]);
    clearTimeout(timer);
    // The server gave no answer: the driver is still signed in, so the app opens
    // without the profile, and a running charge can be seen and stopped as soon
    // as the server is back. The API itself refuses what the driver may not do.
    if (get().status === 'loading') {
      set({ status: 'authenticated', driver: null, locked: biometricEnabled, legal: 'clear' });
    }
  },

  loadProfile: async () => {
    // A slow reply of the session before never lands in the next one.
    const epoch = sessionEpoch();
    // The first answer of this start opens the app, behind the biometric lock.
    const opened = (): Pick<AuthState, 'status' | 'locked'> => {
      const { status, locked, biometricEnabled } = get();
      return {
        status: 'authenticated',
        locked: status === 'loading' ? biometricEnabled : locked,
      };
    };
    try {
      const driver = await api.get<Driver>('/v1/portal/auth/me');
      if (epoch !== sessionEpoch()) return;
      set((s) => ({
        ...opened(),
        driver,
        legal: legalGateFromMe(driver),
        emailUnconfirmed: s.emailUnconfirmed && !driver.emailVerified,
      }));
    } catch (err) {
      if (epoch !== sessionEpoch()) return;
      // The session is fine but the legal documents cannot be checked: keep it
      // and show the retry instead of signing the driver out.
      if (isLegalUnavailable(err)) {
        set({ ...opened(), legal: 'unavailable' });
        return;
      }
      // 401 after a renewal: the server ended the session. Everything else (no
      // network, a timeout, a server error) says nothing about it.
      if (err instanceof ApiError && err.status === 401) await get().endLocalSession();
    }
  },

  login: async (email, password) => {
    const result = await api.post<LoginResult>(
      '/v1/portal/auth/login',
      { email, password },
      { auth: false, attest: true },
    );
    if (isMfaRequired(result)) return result;
    await applySession(result);
    const me = await readMe();
    set({
      status: 'authenticated',
      driver: me.driver ?? result.driver,
      locked: false,
      legal: me.legal,
    });
    return result;
  },

  // The API answers 202 { success: true } for a new and a known email alike
  // and signs nobody in: the driver opens the emailed link, then signs in.
  register: async (input) => {
    await api.post<{ success: true }>('/v1/portal/auth/register', input, {
      auth: false,
      attest: true,
    });
  },

  verifyMfa: async (mfaToken, proof) => {
    const result = await api.post<AuthSuccess & { recoveryCodesRemaining?: number }>(
      '/v1/portal/auth/mfa/verify',
      { mfaToken, ...proof },
      { auth: false },
    );
    await applySession(result);
    const me = await readMe();
    set({
      status: 'authenticated',
      driver: me.driver ?? result.driver,
      locked: false,
      mfaPending: null,
      legal: me.legal,
    });
    return result.recoveryCodesRemaining ?? null;
  },

  logout: async () => {
    // The phone signs out at once. The server hears about it when it can.
    void endServerSession(getRefreshToken(), farewellTokens());
    await clearSession();
    sweepAccountDataFiles();
    set({
      status: 'unauthenticated',
      driver: null,
      locked: false,
      mfaPending: null,
      legal: 'clear',
      emailUnconfirmed: false,
    });
    // Drop every cached driver query (billing, sessions, payment methods), so
    // the next driver to sign in on this device never sees this driver's data.
    queryClient.clear();
  },

  checkLegal: async () => {
    const epoch = sessionEpoch();
    const me = await readMe();
    if (epoch !== sessionEpoch()) return;
    set((s) => ({ legal: me.legal, driver: me.driver ?? s.driver }));
  },

  endLocalSession: async () => {
    await clearSession();
    sweepAccountDataFiles();
    try {
      await forgetPushRegistration();
    } catch {
      // The API removed the push tokens with the account; the local record is best effort.
    }
    set({
      status: 'unauthenticated',
      driver: null,
      locked: false,
      mfaPending: null,
      legal: 'clear',
      emailUnconfirmed: false,
    });
    queryClient.clear();
  },

  setDriver: (driver) => set({ driver }),

  refreshDriver: async () => {
    const epoch = sessionEpoch();
    const before = get().driver;
    const refresh = ++lastRefresh;
    const read = await api.get<Driver>('/v1/portal/auth/me').catch(() => null);
    // A profile saved meanwhile is newer than this answer.
    if (read == null || refresh !== lastRefresh) return;
    if (epoch === sessionEpoch() && get().driver === before) set({ driver: read });
  },

  lock: () => set({ locked: true }),

  unlock: () => set({ locked: false }),

  setBiometricEnabled: async (on) => {
    await SecureStore.setItemAsync(BIOMETRIC_PREF_KEY, on ? '1' : '0', SECURE_STORE_OPTS);
    set({ biometricEnabled: on });
  },

  setMfaPending: (pending) => set({ mfaPending: pending }),
}));

// Sets a new password with the token from the reset email. Pre-auth like login
// and register: the API checks the device attestation on it when attestation is
// enabled, and answers 403 ATTESTATION_FAILED without it.
export async function resetPassword(token: string, password: string): Promise<void> {
  await api.post(
    '/v1/portal/auth/reset-password',
    { token, password },
    { auth: false, attest: true },
  );
}
