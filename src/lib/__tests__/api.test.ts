// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

jest.mock('@/lib/config', () => ({ API_BASE_URL: 'http://api.test' }));
jest.mock('@/lib/device', () => ({
  deviceHeaders: jest.fn(async () => ({
    Accept: 'application/json',
    'X-Client': 'mobile',
    'X-Device-Id': 'dev-1',
  })),
}));
jest.mock('@/lib/attestation', () => ({ getAttestationHeaders: jest.fn(async () => ({})) }));
jest.mock('@/lib/session', () => ({
  sessionEpoch: jest.fn(() => 1),
  replaceTokens: jest.fn(async () => true),
  getAccessToken: jest.fn(() => null),
  isAccessTokenStale: jest.fn(() => false),
  refreshSession: jest.fn(async () => true),
  hasSession: jest.fn(() => false),
}));

import {
  api,
  ApiError,
  apiErrorMessage,
  authorizedTransfer,
  formFieldErrors,
  getApiErrorFieldDetails,
  portalPageUrl,
  portalReasonMessage,
  setOnStepRequired,
  webUrl,
} from '@/lib/api';
import { useConnection } from '@/lib/connection';
import * as session from '@/lib/session';
import * as attestation from '@/lib/attestation';

const sess = session as jest.Mocked<typeof session>;
const attest = attestation as jest.Mocked<typeof attestation>;

const resp = (status: number, body: string, replyHeaders: Record<string, string> = {}): Response =>
  ({
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => replyHeaders[name] ?? null },
    text: async () => body,
  }) as unknown as Response;

const t = (k: string): string => k;

beforeEach(() => {
  jest.clearAllMocks();
  sess.sessionEpoch.mockReturnValue(1);
  sess.getAccessToken.mockReturnValue(null);
  sess.isAccessTokenStale.mockReturnValue(false);
  sess.hasSession.mockReturnValue(false);
  sess.refreshSession.mockResolvedValue(true);
  attest.getAttestationHeaders.mockResolvedValue({});
  (global as unknown as { fetch: jest.Mock }).fetch = jest.fn();
});

describe('authorizedTransfer', () => {
  it('refreshes a stale access token first, then sends it', async () => {
    sess.hasSession.mockReturnValue(true);
    sess.isAccessTokenStale.mockReturnValue(true);
    sess.getAccessToken.mockReturnValue('fresh');
    const transfer = jest.fn(async () => 'file');
    await expect(authorizedTransfer(transfer)).resolves.toBe('file');
    expect(sess.refreshSession).toHaveBeenCalledTimes(1);
    expect(transfer).toHaveBeenCalledWith(
      expect.objectContaining({ 'X-Client': 'mobile', Authorization: 'Bearer fresh' }),
    );
  });

  it('skips the refresh for a current token and sends no token without one', async () => {
    sess.hasSession.mockReturnValue(true);
    const transfer = jest.fn(async (_headers: Record<string, string>) => 'file');
    await authorizedTransfer(transfer);
    expect(sess.refreshSession).not.toHaveBeenCalled();
    expect(transfer.mock.calls[0]?.[0].Authorization).toBeUndefined();
  });

  it('tries once more after a renewal', async () => {
    sess.hasSession.mockReturnValue(true);
    sess.getAccessToken.mockReturnValueOnce('old').mockReturnValueOnce('new');
    const transfer = jest
      .fn<Promise<string>, [Record<string, string>]>()
      .mockRejectedValueOnce(new Error('401'))
      .mockResolvedValueOnce('file');
    await expect(authorizedTransfer(transfer)).resolves.toBe('file');
    expect(transfer.mock.calls.map(([h]) => h.Authorization)).toEqual(['Bearer old', 'Bearer new']);
  });

  it('throws the failure when there is nothing to renew', async () => {
    const failing = (): Promise<string> => Promise.reject(new Error('404'));
    await expect(authorizedTransfer(failing)).rejects.toThrow('404');
    sess.hasSession.mockReturnValue(true);
    sess.refreshSession.mockResolvedValue(false);
    await expect(authorizedTransfer(failing)).rejects.toThrow('404');
  });
});

describe('portal links', () => {
  it('reads an http(s) portalUrl from a refusal and nothing else', () => {
    expect(new ApiError(400, { portalUrl: 'https://portal.test' }).portalUrl).toBe(
      'https://portal.test/',
    );
    expect(new ApiError(400, { portalUrl: 'javascript:alert(1)' }).portalUrl).toBeUndefined();
    expect(new ApiError(400, { portalUrl: 'not a url' }).portalUrl).toBeUndefined();
    expect(new ApiError(400, { portalUrl: 1 }).portalUrl).toBeUndefined();
    expect(new ApiError(400, null).portalUrl).toBeUndefined();
  });

  it('builds a portal page URL from the base and a route', () => {
    expect(portalPageUrl('https://portal.test', '/account/security')).toBe(
      'https://portal.test/account/security',
    );
    expect(portalPageUrl(' https://portal.test/ ', 'account/personal')).toBe(
      'https://portal.test/account/personal',
    );
    expect(portalPageUrl('ftp://portal.test', '/x')).toBeNull();
    expect(portalPageUrl('', '/x')).toBeNull();
    expect(portalPageUrl(undefined, '/x')).toBeNull();
    expect(portalPageUrl(null, '/x')).toBeNull();
  });

  it('accepts only absolute http(s) URLs', () => {
    expect(webUrl('http://a.test/x')).toBe('http://a.test/x');
    expect(webUrl('mailto:a@b.test')).toBeNull();
  });
});

describe('ApiError', () => {
  it('extracts a string code from the body', () => {
    expect(new ApiError(400, { code: 'X' }).code).toBe('X');
  });
  it('returns undefined code for a non-object or codeless body', () => {
    expect(new ApiError(400, null).code).toBeUndefined();
    expect(new ApiError(400, { code: 1 }).code).toBeUndefined();
  });
  it('extracts a server message', () => {
    expect(new ApiError(400, { error: 'bad' }).serverMessage).toBe('bad');
    expect(new ApiError(400, { error: 1 }).serverMessage).toBeUndefined();
    expect(new ApiError(400, 'str').serverMessage).toBeUndefined();
  });
  it('flags server-down statuses', () => {
    expect(new ApiError(503, null).isServerDown).toBe(true);
    expect(new ApiError(404, null).isServerDown).toBe(false);
  });
  it('treats a gateway status without an error code as server-down', () => {
    expect(new ApiError(502, '<html>Bad Gateway</html>').isServerDown).toBe(true);
    expect(new ApiError(504, null).isServerDown).toBe(true);
  });
  it('treats a coded 502/504 as a station failure, not server-down', () => {
    expect(new ApiError(502, { error: 'x', code: 'STATUS_CHECK_REJECTED' }).isServerDown).toBe(
      false,
    );
    expect(new ApiError(504, { error: 'x', code: 'STATUS_CHECK_TIMEOUT' }).isServerDown).toBe(
      false,
    );
  });
});

describe('apiErrorMessage', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
  });
  const translated: Record<string, string> = {
    'errors.STATUS_CHECK_TIMEOUT': 'Zeitüberschreitung bei der Statusabfrage.',
  };
  const tr = (key: string): string => translated[key] ?? key;
  it('prefers the translated message for a known error code', () => {
    const err = new ApiError(504, { error: 'English text', code: 'STATUS_CHECK_TIMEOUT' });
    expect(apiErrorMessage(err, tr)).toBe('Zeitüberschreitung bei der Statusabfrage.');
  });
  const LANGS = ['en', 'es', 'zh', 'de', 'zh-TW'];
  const CODES: [string, number][] = [
    ['FLEET_CREDIT_LIMIT_REACHED', 402],
    ['FLEET_USAGE_LIMIT_REACHED', 402],
    ['PAYMENT_METHOD_REQUIRED', 400],
    ['AUTOCHARGE_CLAIM_REQUIRED', 409],
    ['VEHICLE_ID_IN_USE', 409],
    ['EVSE_IN_USE', 409],
  ];
  it.each(LANGS.flatMap((lang) => CODES.map(([code, status]) => [code, lang, status] as const)))(
    'translates %s in %s',
    (code, lang, status) => {
      const locale = require(`../i18n/${lang}.json`) as { errors: Record<string, string> };
      const expected = locale.errors[code];
      expect(typeof expected).toBe('string');
      const tLocale = (key: string): string =>
        key.startsWith('errors.') ? (locale.errors[key.slice(7)] ?? key) : key;
      const err = new ApiError(status, { error: 'English text', code });
      expect(apiErrorMessage(err, tLocale)).toBe(expected);
    },
  );
  // A catalogue lookup like i18next's t for one locale file.
  const localeT =
    (lang: string) =>
    (key: string, values?: Record<string, unknown>): string => {
      const catalogue = require(`../i18n/${lang}.json`) as Record<string, unknown>;
      const value = key
        .split('.')
        .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], catalogue);
      return typeof value === 'string'
        ? value.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(values?.[name] ?? ''))
        : key;
    };

  it.each(['en', 'de', 'es', 'zh', 'zh-TW'])(
    'never shows the English server message of a portal refusal (%s)',
    (lang) => {
      const tl = localeT(lang);
      const disable = new ApiError(400, {
        error: 'Turn off two-factor authentication in the driver portal at https://portal.test',
        code: 'VALIDATION_ERROR',
        portalUrl: 'https://portal.test',
      });
      expect(apiErrorMessage(disable, tl)).toBe(tl('account.portalGeneric'));
      const enroll = new ApiError(403, {
        error: 'Set up two-factor authentication in the driver portal at https://portal.test',
        code: 'MFA_ENROLLMENT_REQUIRED',
        portalUrl: 'https://portal.test',
      });
      expect(apiErrorMessage(enroll, tl)).toBe(tl('account.portalMfaEnrollment'));
      expect(portalReasonMessage(enroll, tl)).toBe(tl('account.portalMfaEnrollment'));
      expect(tl('account.portalGeneric')).not.toBe('account.portalGeneric');
    },
  );

  it.each(LANGS)('words a mobile sign-in only the portal can finish by its reason (%s)', (lang) => {
    const tl = localeT(lang);
    const err = (reason?: string): ApiError =>
      new ApiError(403, {
        error: 'English text',
        code: 'MFA_ENROLLMENT_REQUIRED',
        reason,
        portalUrl: 'https://portal.test',
      });
    for (const reason of ['enrollment', 'factor', 'method_disabled']) {
      const text = apiErrorMessage(err(reason), tl);
      expect(text).toBe(tl(`account.portalMfaReasons.${reason}`));
      expect(text).not.toContain('account.');
    }
    expect(apiErrorMessage(err('later_reason'), tl)).toBe(tl('account.portalMfaEnrollment'));
  });

  // The server's sentence differs from every text of the app, so a message
  // that shows it fails here, in English as in the other languages.
  const SERVER_TEXT = 'Server sentence for API users';
  it.each(LANGS)('never shows a server message (%s)', (lang) => {
    const tl = localeT(lang);
    const cases: [ApiError, string][] = [
      [new ApiError(400, { error: SERVER_TEXT, code: 'VALIDATION_ERROR' }), 'VALIDATION_ERROR'],
      [
        new ApiError(400, {
          error: SERVER_TEXT,
          code: 'VALIDATION_ERROR',
          details: { phone: SERVER_TEXT },
        }),
        'VALIDATION_ERROR',
      ],
      [new ApiError(500, { error: SERVER_TEXT, code: 'INTERNAL_ERROR' }), 'INTERNAL_ERROR'],
      [
        new ApiError(409, { error: SERVER_TEXT, code: 'SESSION_STOP_QUEUED' }),
        'SESSION_STOP_QUEUED',
      ],
      [new ApiError(418, { error: SERVER_TEXT, code: 'CODE_OF_A_LATER_API' }), 'unknown'],
      [new ApiError(400, { error: SERVER_TEXT }), 'unknown'],
      [new ApiError(400, SERVER_TEXT), 'unknown'],
      [new ApiError(400, {}), 'unknown'],
    ];
    for (const [err, key] of cases) {
      const text = apiErrorMessage(err, tl);
      expect(text).toBe(tl(`errors.${key}`));
      expect(text).not.toBe(`errors.${key}`);
      expect(text).not.toContain(SERVER_TEXT);
    }
    expect(apiErrorMessage(new Error(SERVER_TEXT), tl)).toBe(tl('errors.unknown'));
  });

  it('logs the server message of a code without a text', () => {
    apiErrorMessage(new ApiError(418, { error: SERVER_TEXT, code: 'NEW_CODE' }), localeT('en'));
    expect(warn).toHaveBeenCalledWith('API error without a text', 418, 'NEW_CODE', SERVER_TEXT);
    warn.mockClear();
    apiErrorMessage(new ApiError(500, { code: 'INTERNAL_ERROR' }), localeT('en'));
    expect(warn).not.toHaveBeenCalled();
  });

  it('asks to confirm the change when the reply lists the proof kinds', () => {
    const err = new ApiError(400, { code: 'VALIDATION_ERROR', proofKinds: ['password'] });
    expect(apiErrorMessage(err, t)).toBe('common.confirmIdentity');
  });

  it('puts the wait and the limit of the reply into the text', () => {
    const limited = (code: string, seconds?: number): string =>
      apiErrorMessage(new ApiError(429, { code }, seconds), localeT('de'));
    expect(limited('RATE_LIMITED', 42)).toBe('Zu viele Anfragen. Versuche es in 42 Sek. erneut.');
    expect(limited('MFA_LOCKED', 61)).toBe(
      'Zu viele falsche Bestätigungscodes. Versuche es in 2 Min. erneut.',
    );
    expect(limited('MFA_RESEND_LIMITED', 600)).toBe(
      'Zu viele Bestätigungscodes gesendet. Fordere in 10 Min. einen weiteren an.',
    );
    // Without a usable wait: the text without one.
    for (const seconds of [undefined, 0, NaN]) {
      expect(limited('RATE_LIMITED', seconds)).toBe(localeT('de')('errors.RATE_LIMITED'));
    }
    const tooLong = (details?: unknown): string =>
      apiErrorMessage(new ApiError(400, { code: 'RESERVATION_TOO_LONG', details }), localeT('en'));
    expect(tooLong({ maxHours: 12 })).toBe(
      'A reservation can last at most 12 hours. Choose a shorter time.',
    );
    // An API without the details.
    for (const details of [undefined, null, { maxHours: 'x' }]) {
      expect(tooLong(details)).toBe(localeT('en')('errors.RESERVATION_TOO_LONG'));
    }
    // A code whose text with a value is missing keeps the plain one.
    const plain = (key: string): string => (key === 'errors.RATE_LIMITED' ? 'Wait' : key);
    expect(apiErrorMessage(new ApiError(429, { code: 'RATE_LIMITED' }, 5), plain)).toBe('Wait');
  });

  it('maps an unreachable server to the offline copy, not a coded refusal', () => {
    expect(apiErrorMessage(new ApiError(500, null), t)).toBe('common.offline');
    expect(apiErrorMessage(new ApiError(0, { code: 'NETWORK_ERROR' }), t)).toBe('common.offline');
    expect(new ApiError(503, { code: 'MFA_POLICY_UNAVAILABLE' }).isUnreachable).toBe(false);
  });
});

describe('getApiErrorFieldDetails', () => {
  it('returns empty for a non-ApiError', () => {
    expect(getApiErrorFieldDetails(new Error('x'), t)).toEqual({});
  });
  const invalid = (body: Record<string, unknown>): ApiError =>
    new ApiError(400, { code: 'VALIDATION_ERROR', ...body });

  it('returns empty when the body has no usable details', () => {
    expect(getApiErrorFieldDetails(new ApiError(400, null), t)).toEqual({});
    expect(getApiErrorFieldDetails(new ApiError(400, 'str'), t)).toEqual({});
    expect(getApiErrorFieldDetails(invalid({ details: null }), t)).toEqual({});
    expect(getApiErrorFieldDetails(invalid({ details: 'x' }), t)).toEqual({});
  });
  it('keeps only string detail values', () => {
    const err = invalid({ details: { email: 'taken', count: 5 } });
    expect(getApiErrorFieldDetails(err, t)).toEqual({ email: 'fieldErrors.invalid' });
  });
  it('reads no fields from the details of another code', () => {
    const err = new ApiError(400, { code: 'PAYMENT_FAILED', details: { reason: 'declined' } });
    expect(getApiErrorFieldDetails(err, t)).toEqual({});
  });
  it('maps validator messages to the app text', () => {
    // The API's framework error reply: Ajv's message per instance path.
    const err = invalid({
      error: 'body/email must match format "email"',
      details: {
        email: 'must match format "email"',
        address: "must have required property 'line1'",
        note: 'taken',
      },
    });
    expect(getApiErrorFieldDetails(err, t)).toEqual({
      email: 'fieldErrors.email',
      'address/line1': 'fieldErrors.required',
      note: 'fieldErrors.invalid',
    });
  });
  it('names a missing top-level field from a VALIDATION_ERROR reply only', () => {
    const error = "body must have required property 'password'";
    expect(getApiErrorFieldDetails(invalid({ error }), t)).toEqual({
      password: 'fieldErrors.required',
    });
    expect(getApiErrorFieldDetails(new ApiError(400, { error, code: 'OTHER' }), t)).toEqual({});
  });
  it('gives a form its own fields, or null when the reply names none of them', () => {
    const err = invalid({ details: { email: 'taken', language: 'taken' } });
    expect(formFieldErrors(err, t, ['email', 'password'])).toEqual({
      email: 'fieldErrors.invalid',
    });
    expect(formFieldErrors(err, t, ['password'])).toBeNull();
    expect(formFieldErrors(new Error('x'), t, ['email'])).toBeNull();
  });
});

describe('request', () => {
  it('performs a GET and returns parsed JSON', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(resp(200, JSON.stringify({ ok: 1 })));
    await expect(api.get('/x')).resolves.toEqual({ ok: 1 });
    expect(global.fetch).toHaveBeenCalledWith(
      'http://api.test/x',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('attaches the bearer token when authenticated', async () => {
    sess.getAccessToken.mockReturnValue('tok');
    (global.fetch as jest.Mock).mockResolvedValue(resp(200, '{}'));
    await api.get('/x');
    const headers = (global.fetch as jest.Mock).mock.calls[0][1].headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
  });

  it('proactively refreshes a stale token before the call', async () => {
    sess.hasSession.mockReturnValue(true);
    sess.isAccessTokenStale.mockReturnValue(true);
    (global.fetch as jest.Mock).mockResolvedValue(resp(200, '{}'));
    await api.get('/x');
    expect(sess.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('attaches attestation headers and a JSON content-type for an attested post', async () => {
    attest.getAttestationHeaders.mockResolvedValue({ 'X-Device-Attestation': 'a' });
    (global.fetch as jest.Mock).mockResolvedValue(resp(200, '{}'));
    await api.post('/login', { email: 'a' }, { auth: false, attest: true });
    const opts = (global.fetch as jest.Mock).mock.calls[0][1];
    expect(opts.headers['X-Device-Attestation']).toBe('a');
    expect(opts.headers['Content-Type']).toBe('application/json');
    expect(opts.body).toBe(JSON.stringify({ email: 'a' }));
  });

  it('wraps a transport failure as a network ApiError', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error('offline'));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('refreshes and retries once on a 401', async () => {
    sess.hasSession.mockReturnValue(true);
    sess.refreshSession.mockResolvedValue(true);
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(resp(401, '{}'))
      .mockResolvedValueOnce(resp(200, JSON.stringify({ ok: 1 })));
    await expect(api.get('/x')).resolves.toEqual({ ok: 1 });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('throws the 401 when the refresh is refused, which ends the session', async () => {
    sess.hasSession.mockReturnValue(true);
    sess.refreshSession.mockImplementation(async () => {
      sess.hasSession.mockReturnValue(false);
      sess.sessionEpoch.mockReturnValue(2);
      return false;
    });
    (global.fetch as jest.Mock).mockResolvedValue(resp(401, JSON.stringify({ error: 'no' })));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 401 });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('wraps a transport failure during the 401 retry', async () => {
    sess.hasSession.mockReturnValue(true);
    sess.refreshSession.mockResolvedValue(true);
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(resp(401, '{}'))
      .mockRejectedValueOnce(new Error('offline'));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('keeps the Retry-After of a refusal', async () => {
    const body = JSON.stringify({ code: 'RATE_LIMITED' });
    (global.fetch as jest.Mock).mockResolvedValue(resp(429, body, { 'retry-after': '30' }));
    await expect(api.get('/x')).rejects.toMatchObject({ retryAfterSeconds: 30 });
    (global.fetch as jest.Mock).mockResolvedValue(resp(429, body, { 'retry-after': 'soon' }));
    await expect(api.get('/x')).rejects.toMatchObject({ retryAfterSeconds: undefined });
  });

  it('returns undefined for a 204', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(resp(204, ''));
    await expect(api.del('/x')).resolves.toBeUndefined();
  });

  it('returns undefined for an empty body', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(resp(200, ''));
    await expect(api.get('/x')).resolves.toBeUndefined();
  });

  it('returns the raw text when the body is not JSON', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(resp(200, 'plain text'));
    await expect(api.get('/x')).resolves.toBe('plain text');
  });

  it('throws an ApiError carrying the parsed error body on failure', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(resp(400, JSON.stringify({ error: 'bad' })));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 400 });
  });
});

describe('api verb wrappers', () => {
  beforeEach(() => (global.fetch as jest.Mock).mockResolvedValue(resp(200, '{}')));

  it('sends a get with an abort signal of the caller', async () => {
    const signal = new AbortController().signal;
    await api.get('/x', signal);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
  it('getData unwraps the data array from a list response', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(resp(200, JSON.stringify({ data: [1, 2] })));
    await expect(api.getData<number>('/list')).resolves.toEqual([1, 2]);
  });
  it('posts without auth when requested', async () => {
    await api.post('/x', { a: 1 }, { auth: false });
    const headers = (global.fetch as jest.Mock).mock.calls[0][1].headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });
  it('posts with default options', async () => {
    await api.post('/x');
    expect((global.fetch as jest.Mock).mock.calls[0][1].method).toBe('POST');
  });
  it('sends patch, put, and delete with bodies', async () => {
    await api.patch('/x', { a: 1 });
    await api.put('/x', { a: 1 });
    await api.del('/x', { a: 1 });
    const methods = (global.fetch as jest.Mock).mock.calls.map((c) => c[1].method);
    expect(methods).toEqual(['PATCH', 'PUT', 'DELETE']);
  });
});

describe('403 LEGAL_ACCEPTANCE_REQUIRED', () => {
  const legalRefusal = JSON.stringify({ error: 'x', code: 'LEGAL_ACCEPTANCE_REQUIRED' });
  const fetchMock = (): jest.Mock => (global as unknown as { fetch: jest.Mock }).fetch;

  afterEach(() => {
    setOnStepRequired(null);
  });

  it('tells the auth store on a signed-in request, then throws', async () => {
    const cb = jest.fn();
    setOnStepRequired(cb);
    fetchMock().mockResolvedValue(resp(403, legalRefusal));
    await expect(api.get('/v1/portal/sessions')).rejects.toMatchObject({
      status: 403,
      code: 'LEGAL_ACCEPTANCE_REQUIRED',
    });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith('LEGAL_ACCEPTANCE_REQUIRED');
    fetchMock().mockResolvedValue(resp(403, JSON.stringify({ code: 'EMAIL_NOT_VERIFIED' })));
    await expect(api.get('/v1/portal/sessions')).rejects.toBeInstanceOf(ApiError);
    expect(cb).toHaveBeenLastCalledWith('EMAIL_NOT_VERIFIED');
  });

  it('ignores another 403 and a request without a session', async () => {
    const cb = jest.fn();
    setOnStepRequired(cb);
    fetchMock().mockResolvedValue(resp(403, JSON.stringify({ code: 'FORBIDDEN' })));
    await expect(api.get('/v1/portal/sessions')).rejects.toBeInstanceOf(ApiError);
    fetchMock().mockResolvedValue(resp(403, legalRefusal));
    await expect(api.post('/v1/portal/auth/login', {}, { auth: false })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(cb).not.toHaveBeenCalled();
  });

  it('throws without a listener', async () => {
    fetchMock().mockResolvedValue(resp(403, legalRefusal));
    await expect(api.get('/v1/portal/sessions')).rejects.toBeInstanceOf(ApiError);
  });
});

describe('connection', () => {
  const offline = (): boolean => useConnection.getState().offline;

  beforeEach(() => useConnection.setState({ offline: false, lastContactAt: null }));

  it('is lost when no request arrives, and back with the next answer', async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 0 });
    expect(offline()).toBe(true);
    (global.fetch as jest.Mock).mockResolvedValueOnce(resp(404, '{"code":"NOT_FOUND"}'));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 404 });
    expect(offline()).toBe(false);
    expect(useConnection.getState().lastContactAt).not.toBeNull();
  });

  it('stays lost while nothing answers', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error('offline'));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 0 });
    await expect(api.get('/x')).rejects.toMatchObject({ status: 0 });
    expect(offline()).toBe(true);
  });

  it('is lost when a gateway answers, not on an error of the server itself', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(resp(502, '<html>'));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 502 });
    expect(offline()).toBe(true);
    (global.fetch as jest.Mock).mockResolvedValueOnce(resp(500, ''));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 500 });
    expect(offline()).toBe(false);
  });

  it('answers a 401 whose renewal got no answer as a lost connection', async () => {
    sess.hasSession.mockReturnValue(true);
    sess.refreshSession.mockResolvedValue(false);
    (global.fetch as jest.Mock).mockResolvedValue(resp(401, '{"code":"UNAUTHORIZED"}'));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('gives up on a request nobody answers', async () => {
    jest.useFakeTimers();
    (global.fetch as jest.Mock).mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const failed = expect(api.get('/x')).rejects.toMatchObject({ status: 0 });
    await jest.advanceTimersByTimeAsync(20_000);
    await failed;
    jest.useRealTimers();
  });

  it('gives up on a body that never comes after its headers', async () => {
    jest.useFakeTimers();
    (global.fetch as jest.Mock).mockResolvedValue({
      ...resp(200, ''),
      text: () => new Promise(() => undefined),
    });
    const failed = expect(api.get('/x')).rejects.toMatchObject({ status: 0 });
    await jest.advanceTimersByTimeAsync(20_000);
    await failed;
    jest.useRealTimers();
  });

  it('sends the goodbye of an ended session with its own token, never renewed', async () => {
    sess.hasSession.mockReturnValue(true);
    sess.isAccessTokenStale.mockReturnValue(true);
    sess.getAccessToken.mockReturnValue('of the next session');
    (global.fetch as jest.Mock).mockResolvedValue(resp(401, ''));
    await expect(api.post('/x', {}, { token: 'old' })).rejects.toMatchObject({ status: 401 });
    await expect(api.del('/x', undefined, { token: 'old' })).rejects.toMatchObject({ status: 401 });
    expect(sess.refreshSession).not.toHaveBeenCalled();
    for (const [, init] of (global.fetch as jest.Mock).mock.calls as [string, RequestInit][]) {
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer old');
    }
  });

  it("follows the caller's own abort", async () => {
    (global.fetch as jest.Mock).mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          if (init.signal?.aborted === true) reject(new Error('aborted'));
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const controller = new AbortController();
    const failed = expect(api.get('/x', controller.signal)).rejects.toMatchObject({ status: 0 });
    controller.abort();
    await failed;
    expect(offline()).toBe(false);
  });
});

describe('a refused credit card', () => {
  const words: Record<string, string> = {
    'cardRefused.insufficient_funds': 'not enough money',
    'errors.PAYMENT_FAILED': 'refused',
  };
  const say = (k: string): string => words[k] ?? k;

  it('names the reason of the bank, or that it refused', () => {
    const refused = (details: unknown): ApiError =>
      new ApiError(400, { code: 'PAYMENT_FAILED', details });
    expect(apiErrorMessage(refused({ reason: 'insufficient_funds' }), say)).toBe(
      'not enough money',
    );
    expect(apiErrorMessage(refused({ reason: 'card_declined' }), say)).toBe('refused');
    expect(apiErrorMessage(refused(undefined), say)).toBe('refused');
  });
});
