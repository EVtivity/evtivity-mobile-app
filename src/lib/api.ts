// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { API_BASE_URL } from './config';
import { deviceHeaders } from './device';
import { getAttestationHeaders } from './attestation';
import {
  getAccessToken,
  hasSession,
  isAccessTokenStale,
  refreshSession,
  replaceTokens,
  sessionEpoch,
  type SessionTokens,
} from './session';
import { localizeFieldErrors } from './field-errors';
import { reportContact, reportNoContact } from './connection';
import { fetchWithTimeout } from './fetch-timeout';

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: unknown,
    // The reply's Retry-After header in seconds (a rate limit).
    public retryAfterSeconds?: number,
  ) {
    super(`API error ${String(status)}`);
    this.name = 'ApiError';
  }

  get code(): string | undefined {
    if (this.body != null && typeof this.body === 'object') {
      const c = (this.body as Record<string, unknown>).code;
      if (typeof c === 'string') return c;
    }
    return undefined;
  }

  // The API's English text, for logs and API users: never shown to the driver.
  get serverMessage(): string | undefined {
    if (this.body != null && typeof this.body === 'object') {
      const e = (this.body as Record<string, unknown>).error;
      if (typeof e === 'string') return e;
    }
    return undefined;
  }

  // The driver portal, sent with a refusal the app cannot resolve itself (a
  // change that needs a fresh factor proof, a sign-in only the portal can
  // finish). Only an http(s) URL counts.
  get portalUrl(): string | undefined {
    if (this.body == null || typeof this.body !== 'object') return undefined;
    const raw = (this.body as Record<string, unknown>).portalUrl;
    return typeof raw === 'string' ? (webUrl(raw) ?? undefined) : undefined;
  }

  // No answer of the API at all, as opposed to a refusal it named with a code.
  get isUnreachable(): boolean {
    return this.status === 0 || (this.isServerDown && this.code == null);
  }

  // A coded 502/504 is a station failure from the API, not an unreachable server.
  get isServerDown(): boolean {
    if (this.status === 502 || this.status === 504) return this.code == null;
    return [0, 500, 503].includes(this.status);
  }
}

/** The URL when it is an absolute http(s) URL, else null. */
export function webUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
}

/**
 * A page of the driver portal: the portal base URL (a refusal's portalUrl or
 * the branding portalUrl) plus a portal route such as /account/security.
 * Null when the base is not an http(s) URL.
 */
export function portalPageUrl(base: string | null | undefined, path: string): string | null {
  const root = base != null ? webUrl(base) : null;
  if (root == null) return null;
  return `${root.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

function translated(t: Translate, key: string, values?: Record<string, string>): string | null {
  const text = values != null ? t(key, values) : t(key);
  return text !== key ? text : null;
}

/**
 * Why a refusal with a portalUrl sends the driver to the portal, in the app
 * language: the reason of a sign-in only the portal can finish, else the
 * generic "this change is made in the driver portal". A screen that knows the
 * change passes its own reason instead.
 */
export function portalReasonMessage(err: ApiError, t: Translate): string {
  if (err.code !== 'MFA_ENROLLMENT_REQUIRED') return t('account.portalGeneric');
  // An older API sends no reason.
  const reason = (err.body as Record<string, unknown>).reason;
  return (
    (typeof reason === 'string' ? translated(t, `account.portalMfaReasons.${reason}`) : null) ??
    t('account.portalMfaEnrollment')
  );
}

// The value a text of `errorsWithValues` names. A reply without it (an older
// API) gets the plain text of `errors`.
const TEXT_VALUES: Readonly<Record<string, 'wait' | 'maxHours'>> = {
  RATE_LIMITED: 'wait',
  MFA_LOCKED: 'wait',
  MFA_RESEND_LIMITED: 'wait',
  VERIFICATION_RESEND_LIMITED: 'wait',
  RESERVATION_TOO_LONG: 'maxHours',
};

function textValue(err: ApiError, name: 'wait' | 'maxHours', t: Translate): string | null {
  if (name === 'wait') {
    const seconds = err.retryAfterSeconds;
    if (seconds == null || !(seconds > 0)) return null;
    return seconds < 60
      ? t('errorWait.seconds', { n: Math.ceil(seconds) })
      : t('errorWait.minutes', { n: Math.ceil(seconds / 60) });
  }
  const details = (err.body as Record<string, unknown>).details;
  const value =
    details != null && typeof details === 'object'
      ? (details as Record<string, unknown>)[name]
      : undefined;
  return typeof value === 'number' ? String(value) : null;
}

/**
 * The text of any thrown error in the app language, the only way an error
 * reaches the driver. An API refusal is worded by its code (`errors.{code}`,
 * with the values it names from `errorsWithValues`), never with the server's
 * English message. A code without a text, and any other error, gives the
 * general "Something went wrong", and the API's message goes to the log.
 */
export function apiErrorMessage(err: unknown, t: Translate): string {
  if (!(err instanceof ApiError)) return t('errors.unknown');
  if (err.portalUrl != null) return portalReasonMessage(err, t);
  if (err.isUnreachable) return t('common.offline');
  const code = err.code;
  if (code === 'PAYMENT_FAILED') {
    // Why the bank refused the credit card, where the driver can do something about it.
    const details = (err.body as { details?: { reason?: unknown } }).details;
    const text = translated(t, `cardRefused.${String(details?.reason)}`);
    if (text != null) return text;
  }
  // The change needs a fresh proof of who the driver is.
  if (
    code === 'VALIDATION_ERROR' &&
    Array.isArray((err.body as Record<string, unknown>).proofKinds)
  ) {
    return t('common.confirmIdentity');
  }
  if (code != null) {
    const name = TEXT_VALUES[code];
    const value = name != null ? textValue(err, name, t) : null;
    const text =
      (name != null && value != null
        ? translated(t, `errorsWithValues.${code}`, { [name]: value })
        : null) ?? translated(t, `errors.${code}`);
    if (text != null) return text;
  }
  console.warn('API error without a text', err.status, code, err.serverMessage);
  return t('errors.unknown');
}

// The raw `details` map of a VALIDATION_ERROR reply: field name to the server's message.
function fieldDetails(err: ApiError): Record<string, string> {
  const details = (err.body as Record<string, unknown>).details;
  if (details == null || typeof details !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(details as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

// Field-level validation errors (VALIDATION_ERROR replies carry a details map,
// and name a missing top-level field in `error`) so forms can show a message
// next to the offending input, in the app language: the server's validator
// text maps to the app's own messages (`localizeFieldErrors`).
export function getApiErrorFieldDetails(err: unknown, t: Translate): Record<string, string> {
  // The details of another code are values, not fields.
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_ERROR') return {};
  return localizeFieldErrors(fieldDetails(err), err.serverMessage, t);
}

/**
 * The field errors of the given inputs, or null when the reply names none of
 * them: the form then shows `apiErrorMessage`.
 */
export function formFieldErrors(
  err: unknown,
  t: Translate,
  fields: readonly string[],
): Record<string, string> | null {
  const shown = Object.entries(getApiErrorFieldDetails(err, t)).filter(([field]) =>
    fields.includes(field),
  );
  return shown.length > 0 ? Object.fromEntries(shown) : null;
}

/**
 * What the driver has to do before the API answers anything else: answer a
 * legal document (an operator can publish a version mid-session), or confirm
 * the email address.
 */
export type RequiredStep = 'LEGAL_ACCEPTANCE_REQUIRED' | 'EMAIL_NOT_VERIFIED';

// Called when a signed-in request is refused for such a step: the auth store
// shows it. Set by the auth store, which imports this module.
let onStepRequired: ((step: RequiredStep) => void) | null = null;
export function setOnStepRequired(cb: ((step: RequiredStep) => void) | null): void {
  onStepRequired = cb;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  // Endpoints under /v1/portal/auth that are reachable without a session.
  auth?: boolean;
  // Pre-auth endpoints (login, register, forgot-password) attach a device
  // attestation token in place of reCAPTCHA when the device supports it.
  attest?: boolean;
  // The access token of a session the phone has already ended (the goodbye of
  // a sign-out): sent as it is, never renewed.
  token?: string;
  // The change ends every session of the driver and answers with a new one for
  // this phone, which is stored. An older server answers without tokens.
  renewsSession?: boolean;
  signal?: AbortSignal;
}

async function baseHeaders(includeAuth: boolean): Promise<Record<string, string>> {
  // No Content-Type here: it is set per-request only when a body is sent. A
  // DELETE/GET with `Content-Type: application/json` but no body makes Fastify
  // reject the request with "body cannot be empty".
  const headers = await deviceHeaders();
  if (includeAuth) {
    const token = getAccessToken();
    if (token != null) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

type Step = <T>(step: Promise<T>) => Promise<T>;

/**
 * Ties a request to the session it starts in. Every wait of the request goes
 * through the returned step, which goes on only while that session lasts.
 * After a sign-out, or a sign-in of somebody else, the request ends as signed
 * out: it is not sent again, and its answer reaches nobody. A request that
 * starts without a session is tied to none.
 */
function tiedToSession(): Step {
  const mine = hasSession() ? sessionEpoch() : null;
  const check = (): void => {
    if (mine != null && mine !== sessionEpoch()) {
      throw new ApiError(401, { error: 'Signed out', code: 'UNAUTHORIZED' });
    }
  };
  return (step) =>
    step.then(
      (value) => {
        check();
        return value;
      },
      (err: unknown) => {
        check();
        throw err;
      },
    );
}

/**
 * Runs an authenticated transfer outside the JSON client (a file download) in
 * the session it starts in. A failure (an access token that expired on the way
 * answers 401) is tried once more after a renewal.
 */
export async function authorizedTransfer<T>(
  transfer: (headers: Record<string, string>) => Promise<T>,
): Promise<T> {
  const step = tiedToSession();
  if (hasSession() && isAccessTokenStale()) await step(refreshSession());
  const run = async (): Promise<T> => step(transfer(await step(baseHeaders(true))));
  try {
    return await run();
  } catch (err) {
    // Never renews the session of the next driver: ends here when this one is over.
    await step(Promise.resolve());
    if (!hasSession() || !(await step(refreshSession()))) throw err;
    return run();
  }
}

// A read gives up sooner than a write: a start or a stop waits for the charger.
const READ_TIMEOUT_MS = 20_000;
const WRITE_TIMEOUT_MS = 60_000;

function networkError(signal?: AbortSignal): ApiError {
  // A request the caller took back says nothing about the connection.
  if (signal?.aborted !== true) reportNoContact();
  return new ApiError(0, { error: 'Network request failed', code: 'NETWORK_ERROR' });
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const needsAuth = opts.auth !== false && opts.token == null;

  const asked = sessionEpoch();
  const step: Step = needsAuth ? tiedToSession() : (wait) => wait;

  // Proactively refresh a stale access token before the call rather than
  // eating a guaranteed 401 round-trip.
  if (needsAuth && hasSession() && isAccessTokenStale()) {
    await step(refreshSession());
  }

  // Produce the attestation token once before sending. Pre-auth endpoints do
  // not retry, so this never runs twice.
  const attestHeaders = opts.attest === true ? await getAttestationHeaders() : undefined;

  const send = async (): Promise<{ res: Response; text: string }> => {
    const headers = await step(baseHeaders(needsAuth));
    if (opts.token != null) headers.Authorization = `Bearer ${opts.token}`;
    if (attestHeaders != null) Object.assign(headers, attestHeaders);
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      return await fetchWithTimeout(
        `${API_BASE_URL}${path}`,
        {
          method,
          headers,
          ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
          ...(opts.signal ? { signal: opts.signal } : {}),
        },
        method === 'GET' ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS,
        async (reply) => ({ res: reply, text: reply.status === 204 ? '' : await reply.text() }),
      );
    } catch {
      throw networkError(opts.signal);
    }
  };

  let { res, text } = await step(send());

  // One reactive refresh-and-retry on 401 for authenticated calls.
  if (res.status === 401 && needsAuth && hasSession()) {
    // The renewal got no answer, so nobody refused the session: this is a lost
    // connection, not a 401. A refusal ends it, and this request with it.
    if (!(await step(refreshSession()))) throw networkError();
    ({ res, text } = await step(send()));
  }

  const data = text.length > 0 ? safeJson(text) : undefined;

  if (!res.ok) {
    const err = new ApiError(res.status, data, retryAfterOf(res));
    // A gateway answers for a server it cannot reach.
    if (err.isUnreachable && res.status !== 500) reportNoContact();
    else reportContact();
    const { code } = err;
    if (needsAuth && (code === 'LEGAL_ACCEPTANCE_REQUIRED' || code === 'EMAIL_NOT_VERIFIED')) {
      onStepRequired?.(code);
    }
    throw err;
  }
  reportContact();
  if (opts.renewsSession === true) {
    const { token, refreshToken, expiresIn } = data as Partial<SessionTokens>;
    if (token != null && refreshToken != null && expiresIn != null) {
      await step(replaceTokens({ token, refreshToken, expiresIn }, asked));
    }
  }
  return data as T;
}

// Retry-After in seconds. The API never sends the date form.
function retryAfterOf(res: Response): number | undefined {
  const seconds = Number(res.headers.get('retry-after') ?? '');
  return seconds > 0 ? seconds : undefined;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal): Promise<T> =>
    signal ? request<T>(path, { signal }) : request<T>(path),
  // Fetch a list endpoint shaped `{ data: T[] }` and return just the rows.
  getData: <T>(path: string, signal?: AbortSignal): Promise<T[]> =>
    api.get<{ data: T[] }>(path, signal).then((r) => r.data),
  post: <T>(
    path: string,
    body?: unknown,
    opts?: Pick<RequestOptions, 'auth' | 'attest' | 'token' | 'renewsSession'>,
  ): Promise<T> => request<T>(path, { method: 'POST', body, ...opts }),
  patch: <T>(
    path: string,
    body?: unknown,
    opts?: Pick<RequestOptions, 'renewsSession'>,
  ): Promise<T> => request<T>(path, { method: 'PATCH', body, ...opts }),
  put: <T>(path: string, body?: unknown): Promise<T> => request<T>(path, { method: 'PUT', body }),
  del: <T>(path: string, body?: unknown, opts?: { token: string }): Promise<T> =>
    request<T>(path, { method: 'DELETE', body, ...opts }),
};
