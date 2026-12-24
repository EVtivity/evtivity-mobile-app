// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL } from './config';
import { deviceHeaders, SECURE_STORE_OPTS } from './device';
import { fetchWithTimeout } from './fetch-timeout';

// Token lifecycle for the Bearer mobile session. Tokens live in the OS keychain
// (expo-secure-store), never AsyncStorage. This module owns the single-flight
// refresh and is the only place that touches the stored tokens. It deliberately
// does NOT import the API client or the auth store, so there is no import cycle:
// api.ts and auth.ts both depend on this, not the other way around.

const ACCESS_KEY = 'ev_access_token';
const REFRESH_KEY = 'ev_refresh_token';
const EXPIRES_KEY = 'ev_expires_at';
// Refresh slightly before expiry so an in-flight request never races the clock.
const REFRESH_SKEW_MS = 30_000;

export interface SessionTokens {
  token: string;
  refreshToken: string;
  expiresIn: number;
}

let accessToken: string | null = null;
let refreshToken: string | null = null;
let expiresAt = 0;
// Raised by every sign-in and sign-out. Whatever began before and answers after
// belongs to a session that is over, and changes nothing.
let epoch = 0;
let onLogout: (() => void) | null = null;
let onRenew: (() => void) | null = null;

export function setOnLogout(cb: () => void): void {
  onLogout = cb;
}

// Runs after every successful renewal (auth.ts registers the push token again).
export function setOnRenew(cb: () => void): void {
  onRenew = cb;
}

// How long one renewal may take before the call that needs it gives up.
const REFRESH_TIMEOUT_MS = 20_000;

// Whether the server refused the refresh token, which ends the session: a 401
// (INVALID_REFRESH_TOKEN, ACCOUNT_DISABLED, MFA_ENROLLMENT_REQUIRED), or
// another client error the API named with a code. A page of a proxy or a Wi-Fi
// login in front of the API carries no code and says nothing about the session.
// 408, 429 and 5xx (503 MFA_POLICY_UNAVAILABLE keeps the refresh token for the
// next try) are transient and keep it.
function isRefusal(status: number, body: unknown): boolean {
  if (status === 401) return true;
  if (status < 400 || status >= 500 || status === 408 || status === 429) return false;
  return typeof (body as { code?: unknown } | null)?.code === 'string';
}

async function jsonOf(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

// The keychain follows the memory: every change writes what the memory holds
// then, one write after the other, so a renewal that is still being stored never
// lands after the sign-out that removes it. A write that fails (iOS refuses the
// keychain while the phone is locked) is tried again until it works, and the
// session goes on in memory meanwhile.
const RETRY_MS = [1_000, 5_000, 15_000, 60_000] as const;
// In the ordinary storage, which works while the keychain does not: tokens of a
// signed-out session are still in the keychain. The next start removes them
// instead of signing in with them.
const SIGNED_OUT_KEY = 'ev_signed_out';

let writes: Promise<void> = Promise.resolve();
let retry: ReturnType<typeof setTimeout> | undefined;

function persist(failures = 0): Promise<void> {
  clearTimeout(retry);
  writes = writes.then(async () => {
    try {
      await writeTokens();
      await AsyncStorage.removeItem(SIGNED_OUT_KEY).catch(() => undefined);
    } catch {
      if (refreshToken == null) {
        await AsyncStorage.setItem(SIGNED_OUT_KEY, '1').catch(() => undefined);
      }
      const wait = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)];
      clearTimeout(retry);
      retry = setTimeout(() => void persist(failures + 1), wait);
    }
  });
  return writes;
}

async function writeTokens(): Promise<void> {
  if (refreshToken == null || accessToken == null) {
    await Promise.all([
      SecureStore.deleteItemAsync(ACCESS_KEY),
      SecureStore.deleteItemAsync(REFRESH_KEY),
      SecureStore.deleteItemAsync(EXPIRES_KEY),
    ]);
    return;
  }
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_KEY, accessToken, SECURE_STORE_OPTS),
    SecureStore.setItemAsync(REFRESH_KEY, refreshToken, SECURE_STORE_OPTS),
    SecureStore.setItemAsync(EXPIRES_KEY, String(expiresAt), SECURE_STORE_OPTS),
  ]);
}

/** Changes with every sign-in and sign-out. */
export function sessionEpoch(): number {
  return epoch;
}

/** Restores the session of the last start. False leads to the sign-in. */
export async function loadSession(): Promise<boolean> {
  const mine = epoch;
  let stored: (string | null)[];
  try {
    if ((await AsyncStorage.getItem(SIGNED_OUT_KEY)) != null) {
      await clearSession();
      return false;
    }
    stored = await Promise.all([
      SecureStore.getItemAsync(ACCESS_KEY),
      SecureStore.getItemAsync(REFRESH_KEY),
      SecureStore.getItemAsync(EXPIRES_KEY),
    ]);
  } catch {
    // An unreadable keychain restores nothing. What it holds stays for the next start.
    return hasSession();
  }
  if (epoch !== mine) return hasSession();
  const [a, r, e] = stored;
  accessToken = a ?? null;
  refreshToken = r ?? null;
  expiresAt = Number(e ?? 0);
  return hasSession();
}

async function store(s: SessionTokens): Promise<void> {
  accessToken = s.token;
  refreshToken = s.refreshToken;
  expiresAt = Date.now() + s.expiresIn * 1000;
  await persist();
}

/**
 * Stores the tokens of a reply that replaced the session of the same driver
 * (password change, sign-in code setup). The session number stays, so other
 * requests under way go on with the new tokens. Only for the session that
 * asked: false, with nothing stored, when it is over.
 */
export async function replaceTokens(s: SessionTokens, asked: number): Promise<boolean> {
  if (asked !== epoch) return false;
  await store(s);
  return asked === epoch;
}

// A sign-in.
export async function setSession(s: SessionTokens): Promise<void> {
  epoch += 1;
  refreshing = null;
  renewal = null;
  await store(s);
}

// A sign-out.
export async function clearSession(): Promise<void> {
  epoch += 1;
  refreshing = null;
  renewal = null;
  accessToken = null;
  refreshToken = null;
  expiresAt = 0;
  await persist();
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getRefreshToken(): string | null {
  return refreshToken;
}

export function hasSession(): boolean {
  return refreshToken != null;
}

export function isAccessTokenStale(): boolean {
  return accessToken == null || Date.now() >= expiresAt - REFRESH_SKEW_MS;
}

type Renewal = SessionTokens | 'refused' | null;

let refreshing: Promise<boolean> | null = null;
// What the server answers to the renewal under way.
let renewal: Promise<Renewal> | null = null;

// Single-flight refresh: concurrent callers share one network round-trip. Uses
// a raw fetch (not the API client) so a 401 during refresh cannot recurse.
export function refreshSession(): Promise<boolean> {
  if (refreshing != null) return refreshing;
  const running = doRefresh().finally(() => {
    if (refreshing !== running) return;
    refreshing = null;
    renewal = null;
  });
  refreshing = running;
  return running;
}

/**
 * Trades a refresh token for new tokens and stores nothing: 'refused' when the
 * server ended the session, null when it gave no answer.
 */
export async function renewTokens(token: string): Promise<Renewal> {
  try {
    const headers = { ...(await deviceHeaders()), 'Content-Type': 'application/json' };
    const { ok, status, body } = await fetchWithTimeout(
      `${API_BASE_URL}/v1/portal/auth/refresh`,
      { method: 'POST', headers, body: JSON.stringify({ refreshToken: token }) },
      REFRESH_TIMEOUT_MS,
      async (res) => ({
        ok: res.ok,
        status: res.status,
        // A page of a proxy is not JSON.
        body: await jsonOf(res),
      }),
    );
    if (!ok) return isRefusal(status, body) ? 'refused' : null;
    const tokens = body as Partial<SessionTokens> | null;
    // Not the API (a Wi-Fi login page answers everything with 200).
    if (typeof tokens?.token !== 'string' || typeof tokens.refreshToken !== 'string') return null;
    return tokens as SessionTokens;
  } catch {
    // Network error: only an explicit refusal of the server ends the session.
    return null;
  }
}

async function doRefresh(): Promise<boolean> {
  const current = refreshToken;
  const mine = epoch;
  if (current == null) return false;
  renewal = renewTokens(current);
  const renewed = await renewal;
  // The driver signed out, or in again, meanwhile: neither store nor end it.
  if (epoch !== mine) return false;
  // Another reply replaced the tokens meanwhile, and ended the ones asked with.
  if (refreshToken !== current) return true;
  if (renewed == null) return false;
  if (renewed === 'refused') {
    await clearSession();
    onLogout?.();
    return false;
  }
  await store(renewed);
  if (epoch !== mine) return false;
  onRenew?.();
  return true;
}

/**
 * The tokens a sign-out ends the session with on the server, read before the
 * phone forgets them. With a renewal under way they are the renewed ones: the
 * renewed session must not live on. Null when they have to be renewed first.
 */
export async function farewellTokens(): Promise<SessionTokens | null> {
  if (renewal != null) {
    const renewed = await renewal;
    return renewed === 'refused' ? null : renewed;
  }
  if (refreshToken == null || accessToken == null || isAccessTokenStale()) return null;
  return { token: accessToken, refreshToken, expiresIn: 0 };
}
