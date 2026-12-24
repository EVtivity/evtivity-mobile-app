// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import * as SecureStore from 'expo-secure-store';
import { api, ApiError } from './api';
import { SECURE_STORE_OPTS } from './device';
import { unregisterPushToken } from './push';
import { renewTokens, type SessionTokens } from './session';

// What a sign-out still has to tell the server: remove the push token of the
// phone, then end the session. The phone signs out at once and may have no
// connection then, so a goodbye waits (in the keychain, like the tokens it
// needs) and is tried again at the next start and with the next connection.
// Without it the phone keeps getting the notifications of the driver before.

const GOODBYES_KEY = 'ev_goodbyes';
// More never wait: each one is a sign-out nobody could tell the server.
const MAX_WAITING = 5;

interface Goodbye {
  refreshToken: string;
  pushToken: string | null;
}

let waiting: Goodbye[] | null = null;

async function load(): Promise<Goodbye[]> {
  if (waiting != null) return waiting;
  let stored: Goodbye[] = [];
  try {
    stored = JSON.parse((await SecureStore.getItemAsync(GOODBYES_KEY)) ?? '[]') as Goodbye[];
  } catch {
    // An unreadable keychain: what this start adds is kept in memory.
  }
  // Another caller may have loaded them meanwhile.
  waiting ??= stored;
  return waiting;
}

async function save(): Promise<void> {
  try {
    if (waiting == null || waiting.length === 0) await SecureStore.deleteItemAsync(GOODBYES_KEY);
    else {
      await SecureStore.setItemAsync(GOODBYES_KEY, JSON.stringify(waiting), SECURE_STORE_OPTS);
    }
  } catch {
    // Kept in memory: this start tries them on.
  }
}

/** Whether the server got it: a refusal counts, no answer does not. */
async function told(step: Promise<unknown>): Promise<boolean> {
  try {
    await step;
    return true;
  } catch (err) {
    if (!(err instanceof ApiError)) return true;
    const { status } = err;
    return status >= 400 && status < 500 && status !== 408 && status !== 429;
  }
}

/** True when nothing is left to tell. */
async function deliver(goodbye: Goodbye, known: SessionTokens | null): Promise<boolean> {
  const tokens = known ?? (await renewTokens(goodbye.refreshToken));
  if (tokens === 'refused') return true;
  if (tokens == null) return false;
  if (tokens.refreshToken !== goodbye.refreshToken) {
    goodbye.refreshToken = tokens.refreshToken;
    await save();
  }
  const { token, refreshToken } = tokens;
  if (goodbye.pushToken != null) {
    // Before the logout, which ends the access token.
    if (!(await told(unregisterPushToken(goodbye.pushToken, token)))) return false;
    goodbye.pushToken = null;
  }
  return told(api.post('/v1/portal/auth/logout', { refreshToken }, { token }));
}

let sending: Promise<void> = Promise.resolve();

function settle(goodbye: Goodbye, known: SessionTokens | null): Promise<void> {
  sending = sending.then(async () => {
    if (!(await load()).includes(goodbye)) return;
    if (await deliver(goodbye, known)) {
      waiting = (await load()).filter((g) => g !== goodbye);
    }
    await save();
  });
  return sending;
}

/**
 * Tells the server about a sign-out, now or as soon as it can be reached.
 * `known` are the tokens the session had, null when they have to be renewed.
 */
export async function sayGoodbye(
  refreshToken: string,
  pushToken: string | null,
  known: SessionTokens | null,
): Promise<void> {
  const goodbye = { refreshToken, pushToken };
  waiting = [...(await load()), goodbye].slice(-MAX_WAITING);
  await save();
  await settle(goodbye, known);
}

/** Tries every goodbye that still waits. */
export async function sendWaitingGoodbyes(): Promise<void> {
  for (const goodbye of await load()) await settle(goodbye, null);
}
