// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Charger links that open the app: the station's dynamic QR code (OCPP 2.1
// C25, `<portal>/qr/{station}/{evse}/{totp}/{version}`) and the static charger
// link (`<portal>/charge/{station}(/{evse})`), from a camera scan (iOS
// Universal Link, Android App Link) or the in-app scanner. Pure logic: the
// QR link screen renders the step `qrLinkStep` returns and calls no route
// except through it.

/** The internal route of the QR link screen, followed by the encoded link. */
export const QR_LINK_ROUTE_PREFIX = '/qr-link?url=';

/** How long a received link and its checked result are kept (the CSMS scan token life). */
export const QR_LINK_TTL_MS = 10 * 60 * 1000;

// Station and connector ids are opaque tokens: letters, digits, and a few
// separators, bounded in length (same rule as the scanner).
const ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const EVSE_RE = /^[1-9]\d{0,4}$/;

/** Limits a station adds to its QR code URL (C25.FR.04 to FR.06); the station enforces them. */
export interface QrLimits {
  /** maxenergy, in Wh. */
  maxEnergyWh?: number;
  /** maxtime, in seconds. */
  maxTimeSeconds?: number;
  /** maxcost, in the station currency (major units). */
  maxCost?: number;
}

export type ChargerLink =
  | {
      kind: 'dynamic';
      url: string;
      /** The same page on the portal's browser-only path (see browserPath). */
      browserUrl: string;
      host: string;
      stationId: string;
      evseId: number;
      limits: QrLimits;
    }
  | {
      kind: 'static';
      url: string;
      browserUrl: string;
      host: string;
      stationId: string;
      evseId: string | null;
    };

// A strict http(s) URL: a bare host (letters, digits, dots, hyphens; no user
// info), an optional port, path, query and fragment. React Native's URL class
// matches the host with a loose pattern, so the app never trusts it for the
// host check and parses the URL here, the same on device and in tests.
const URL_RE = /^(https?):\/\/([A-Za-z0-9.-]+)(?::(\d{1,5}))?(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/;

interface ParsedUrl {
  protocol: 'http' | 'https';
  host: string;
  path: string;
  query: Map<string, string>;
  /** The URL without its fragment. */
  href: string;
  /** Scheme, host and port, as written. */
  origin: string;
  /** The raw query with its `?`, or empty. */
  search: string;
}

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

function parseUrl(raw: string): ParsedUrl | null {
  const value = raw.trim();
  const m = URL_RE.exec(value);
  if (m == null) return null;
  // Groups 1, 2 and 4 always match (the pattern requires them or defaults them).
  const host = (m[2] as string).toLowerCase();
  if (host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
    return null;
  }
  const query = new Map<string, string>();
  for (const pair of (m[5] ?? '').split('&')) {
    if (pair === '') continue;
    const at = pair.indexOf('=');
    const key = decode((at < 0 ? pair : pair.slice(0, at)).replace(/\+/g, ' '));
    const val = decode((at < 0 ? '' : pair.slice(at + 1)).replace(/\+/g, ' '));
    if (key != null && val != null && !query.has(key)) query.set(key, val);
  }
  const hashAt = value.indexOf('#');
  return {
    protocol: m[1]?.toLowerCase() === 'https' ? 'https' : 'http',
    host,
    path: m[4] ?? '/',
    query,
    href: hashAt < 0 ? value : value.slice(0, hashAt),
    origin: `${m[1] as string}://${m[2] as string}${m[3] != null ? `:${m[3]}` : ''}`,
    search: m[5] != null && m[5] !== '' ? `?${m[5]}` : '',
  };
}

/**
 * Portal path prefix that never opens the app: the portal serves the QR and
 * charger pages under it too, and the association files do not list it. A
 * link handed to the in-app browser must use it: on Android a Custom Tab
 * opened on a verified `/qr/` or `/charge/` URL hands it straight back to the
 * app (checked on an Android 15 emulator with Chrome Custom Tabs).
 */
export const BROWSER_ONLY_PREFIX = '/web';

function browserUrl(url: ParsedUrl, pathFrom: number): string {
  const parts = url.path.split('/');
  const path = [
    ...parts.slice(0, pathFrom),
    BROWSER_ONLY_PREFIX.slice(1),
    ...parts.slice(pathFrom),
  ].join('/');
  return `${url.origin}${path}${url.search}`;
}

function positive(value: string | undefined): number | null {
  if (value == null || value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The QR code limits from a URL query (invalid or missing values left out). */
export function qrLimits(query: ReadonlyMap<string, string>): QrLimits {
  const energy = positive(query.get('maxenergy'));
  const time = positive(query.get('maxtime'));
  const cost = positive(query.get('maxcost'));
  return {
    ...(energy != null ? { maxEnergyWh: Math.round(energy) } : {}),
    ...(time != null ? { maxTimeSeconds: Math.round(time) } : {}),
    ...(cost != null ? { maxCost: cost } : {}),
  };
}

/**
 * Parses an http(s) charger link. A dynamic QR link ends in the five segments
 * `qr/{station}/{evse}/{totp}/{version}` (the CSMS decodes the same ones); a
 * static link has `/charge/{station}` with an optional EVSE. Null for any
 * other URL or a malformed segment.
 */
export function parseChargerLink(raw: string): ChargerLink | null {
  const url = parseUrl(raw);
  if (url == null) return null;
  const parts = url.path.replace(/\/+$/, '').split('/');
  const qrAt = parts.length - 5;
  if (qrAt >= 1 && parts[qrAt] === 'qr') {
    const [stationId, evse, totp, version] = parts.slice(qrAt + 1).map(decode);
    if (
      stationId == null ||
      evse == null ||
      totp == null ||
      version == null ||
      !ID_RE.test(stationId) ||
      !EVSE_RE.test(evse) ||
      totp === '' ||
      version === ''
    ) {
      return null;
    }
    return {
      kind: 'dynamic',
      url: url.href,
      browserUrl: browserUrl(url, qrAt),
      host: url.host,
      stationId,
      evseId: Number(evse),
      limits: qrLimits(url.query),
    };
  }
  const charge = /\/charge\/([^/]+)(?:\/([^/]+))?/.exec(url.path);
  if (charge == null) return null;
  const stationId = decode(charge[1] as string);
  if (stationId == null || !ID_RE.test(stationId)) return null;
  const evse = charge[2] != null ? decode(charge[2]) : null;
  return {
    kind: 'static',
    url: url.href,
    browserUrl: browserUrl(url, url.path.split('/').indexOf('charge')),
    host: url.host,
    stationId,
    evseId: evse != null && ID_RE.test(evse) ? evse : null,
  };
}

/** The host of an http(s) URL, lowercased, or null. */
export function hostOf(value: string | null | undefined): string | null {
  if (value == null) return null;
  return parseUrl(value)?.host ?? null;
}

/**
 * Hosts whose charger links the app sends to its own CSMS: the brand's link
 * domains and the host of the portal URL the CSMS reports (Company Portal URL,
 * else PORTAL_URL). Any other host is another network's charger.
 */
export function allowedHosts(linkDomains: readonly string[], portalUrl?: string | null): string[] {
  const out = linkDomains.map((d) => d.toLowerCase());
  const portal = hostOf(portalUrl);
  if (portal != null && !out.includes(portal)) out.push(portal);
  return out;
}

/** The code check reply of POST /v1/portal/guest/qr/validate, as the screen holds it. */
export type QrCheck =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'offline' }
  | { status: 'invalid'; reason?: string }
  | { status: 'valid'; stationId: string; evseId: number };

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export type QrLinkStep =
  | 'malformed'
  | 'blocked_host'
  | 'expired'
  | 'checking'
  | 'offline'
  | 'invalid'
  | 'sign_in_or_guest'
  | 'go_to_station';

export interface QrLinkInput {
  link: ChargerLink | null;
  allowed: readonly string[];
  receivedAt: number;
  now: number;
  check: QrCheck;
  auth: AuthStatus;
}

/**
 * The one decision of the QR link screen. Order matters: a malformed link, a
 * host outside the allowed set and an old link stop before any network call;
 * a dynamic code goes on only after the CSMS called it valid; only then does
 * the auth status pick the account start or the sign-in and guest choice.
 */
export function qrLinkStep(input: QrLinkInput): QrLinkStep {
  const { link } = input;
  if (link == null) return 'malformed';
  if (!input.allowed.includes(link.host)) return 'blocked_host';
  if (input.now - input.receivedAt > QR_LINK_TTL_MS) return 'expired';
  if (link.kind === 'dynamic') {
    if (input.check.status === 'offline') return 'offline';
    if (input.check.status === 'invalid') return 'invalid';
    if (input.check.status !== 'valid') return 'checking';
    if (input.check.stationId !== link.stationId || input.check.evseId !== link.evseId) {
      return 'invalid';
    }
  }
  if (input.auth === 'loading') return 'checking';
  return input.auth === 'authenticated' ? 'go_to_station' : 'sign_in_or_guest';
}

/** Whether the screen may call the code check now: a dynamic link, allowed, fresh, not checked yet. */
export function shouldCheck(input: QrLinkInput): boolean {
  return (
    input.link?.kind === 'dynamic' &&
    input.allowed.includes(input.link.host) &&
    input.now - input.receivedAt <= QR_LINK_TTL_MS &&
    input.check.status === 'idle'
  );
}

/** Route params of the station screen for a link: the station and the scanned connector only. */
export function stationParams(link: ChargerLink): Record<string, string> {
  const params: Record<string, string> = { stationId: link.stationId };
  if (link.evseId != null) params['evseId'] = String(link.evseId);
  return params;
}

// The paths of charger links on a portal host (the app links of the brand).
const CHARGER_PATH_RE = /^\/(?:qr|charge)(?:\/|$)/;

/**
 * The internal route a system link opens (`+native-intent`): a charger link on
 * one of the brand's link hosts goes to the QR link screen with the original
 * URL, a broken one too, where the screen says so; any other link keeps its
 * path.
 */
export function systemLinkRoute(path: string, linkDomains: readonly string[]): string {
  const url = parseUrl(path);
  if (url == null || !linkDomains.map((d) => d.toLowerCase()).includes(url.host)) return path;
  if (parseChargerLink(path) == null && !CHARGER_PATH_RE.test(url.path)) return path;
  return `${QR_LINK_ROUTE_PREFIX}${encodeURIComponent(url.href)}`;
}

/**
 * The URL the guest button opens: the browser-only page of the link, only
 * over https, or over http when the portal URL the CSMS reports is itself an
 * http address on the same host (a LAN portal).
 * Null when the guest checkout must not open (a plain http link to any other
 * host).
 */
export function guestBrowserUrl(link: ChargerLink, portalUrl?: string | null): string | null {
  if (link.browserUrl.startsWith('https://')) return link.browserUrl;
  const portal = (portalUrl ?? '').trim().toLowerCase();
  return portal.startsWith('http://') && link.host === hostOf(portal) ? link.browserUrl : null;
}

/**
 * Where the in-app scanner goes with a scanned code: every charger link, the
 * dynamic QR code and the static charger link alike, opens the QR link screen,
 * which checks the host against the allowed hosts before anything else. Null
 * for anything that is not an http(s) charger link.
 */
export function scannerLinkUrl(data: string): string | null {
  return parseChargerLink(data)?.url ?? null;
}
