// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import { api, setOnLegalRequired } from './api';
import { SECURE_STORE_OPTS } from './device';
import {
  loadSession,
  setSession,
  clearSession,
  hasSession,
  getRefreshToken,
  setOnLogout,
  setOnRenew,
} from './session';
import { forgetPushRegistration, registerPushToken, unregisterPushToken } from './push';
import { queryClient } from './query';
import { sweepAccountDataFiles } from './account-data';
import type { AuthSuccess, Driver, LoginResult } from './types';
import {
  isLegalUnavailable,
  legalGateFromMe,
  type LegalDocumentType,
  type LegalGateState,
} from './legal';
import { isMfaRequired } from './types';

const BIOMETRIC_PREF_KEY = 'ev_biometric_lock';

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

// Carries the short-lived MFA token between the login screen and the verify
// screen in memory, so it never lands in navigation params or a deep link.
// challengeId names the email or SMS code the API sent (TOTP has none); the API
// checks an email or SMS code only with it, and a resend replaces it.
interface MfaPending {
  mfaToken: string;
  method: string;
  challengeId?: number;
}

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

  hydrate: () => Promise<void>;
  login: (email: string, password: string) => Promise<LoginResult>;
  register: (input: {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    /** The app language the visitor registers in (the new account's language). */
    language?: string;
    /** The current version of every document a new account owes (GET /v1/portal/legal/current). */
    legalAcceptances?: { documentType: LegalDocumentType; versionId: string }[];
  }) => Promise<void>;
  verifyMfa: (mfaToken: string, code: string, challengeId?: number) => Promise<void>;
  logout: () => Promise<void>;
  // Reads GET /v1/portal/auth/me again: the profile and what is owed.
  checkLegal: () => Promise<void>;
  // Ends the session on this device only, for a session the server already
  // ended (the account was deleted): no logout call, tokens and caches cleared.
  endLocalSession: () => Promise<void>;
  setDriver: (driver: Driver) => void;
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

export const useAuth = create<AuthState>((set, get) => ({
  status: 'loading',
  driver: null,
  locked: false,
  biometricEnabled: false,
  mfaPending: null,
  legal: 'clear',

  hydrate: async () => {
    // A data export left by an app killed while sharing goes at launch.
    sweepAccountDataFiles();
    setOnLogout(() => {
      set({ status: 'unauthenticated', driver: null, locked: false, legal: 'clear' });
      // The server ended the session: drop the cached driver queries too.
      queryClient.clear();
    });
    setOnRenew(reRegisterPushAfterRenewal);
    // A renewal published mid-session: any refused request brings the step back.
    setOnLegalRequired(() => {
      if (get().status === 'authenticated') set({ legal: 'owed' });
    });
    const restored = await loadSession();
    const biometricEnabled = (await SecureStore.getItemAsync(BIOMETRIC_PREF_KEY)) === '1';
    if (!restored) {
      set({ status: 'unauthenticated', driver: null, biometricEnabled });
      return;
    }
    try {
      const driver = await api.get<Driver>('/v1/portal/auth/me');
      set({
        status: 'authenticated',
        driver,
        biometricEnabled,
        locked: biometricEnabled,
        legal: legalGateFromMe(driver),
      });
    } catch (err) {
      // The session is fine but the legal documents cannot be checked: keep it
      // and show the retry instead of signing the driver out.
      if (isLegalUnavailable(err)) {
        set({
          status: 'authenticated',
          driver: null,
          biometricEnabled,
          locked: biometricEnabled,
          legal: 'unavailable',
        });
        return;
      }
      await clearSession();
      set({ status: 'unauthenticated', driver: null, biometricEnabled });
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

  verifyMfa: async (mfaToken, code, challengeId) => {
    const result = await api.post<AuthSuccess>(
      '/v1/portal/auth/mfa/verify',
      challengeId != null ? { mfaToken, code, challengeId } : { mfaToken, code },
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
  },

  logout: async () => {
    const refreshToken = getRefreshToken();
    try {
      await unregisterPushToken();
    } catch {
      // Best effort: a failed push unregister must not block logout. Forget the
      // local registration anyway, so the next sign-in registers again.
      try {
        await forgetPushRegistration();
      } catch {
        // The keychain is unavailable: the next sign-in forgets it too.
      }
    }
    if (hasSession()) {
      try {
        await api.post('/v1/portal/auth/logout', refreshToken != null ? { refreshToken } : {});
      } catch {
        // Logout is local-authoritative: clear regardless of the server result.
      }
    }
    await clearSession();
    sweepAccountDataFiles();
    set({
      status: 'unauthenticated',
      driver: null,
      locked: false,
      mfaPending: null,
      legal: 'clear',
    });
    // Drop every cached driver query (billing, sessions, payment methods), so
    // the next driver to sign in on this device never sees this driver's data.
    queryClient.clear();
  },

  checkLegal: async () => {
    const me = await readMe();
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
    });
    queryClient.clear();
  },

  setDriver: (driver) => set({ driver }),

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
