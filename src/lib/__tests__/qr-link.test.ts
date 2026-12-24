// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import {
  QR_LINK_TTL_MS,
  allowedHosts,
  guestBrowserUrl,
  scannerLinkUrl,
  hostOf,
  parseChargerLink,
  qrLimits,
  qrLinkStep,
  shouldCheck,
  stationParams,
  systemLinkRoute,
  type ChargerLink,
  type QrLinkInput,
} from '../qr-link';

const QR = 'https://portal.acme.com/qr/CS-1000/2/aHicux89/v1';

describe('parseChargerLink', () => {
  it('parses a dynamic QR link with its limits', () => {
    expect(parseChargerLink(`${QR}?maxenergy=20000&maxtime=3600.4&maxcost=12.5#x`)).toEqual({
      kind: 'dynamic',
      url: `${QR}?maxenergy=20000&maxtime=3600.4&maxcost=12.5`,
      browserUrl:
        'https://portal.acme.com/web/qr/CS-1000/2/aHicux89/v1?maxenergy=20000&maxtime=3600.4&maxcost=12.5',
      host: 'portal.acme.com',
      stationId: 'CS-1000',
      evseId: 2,
      limits: { maxEnergyWh: 20000, maxTimeSeconds: 3600, maxCost: 12.5 },
    });
  });

  it('keeps a portal base path and decodes the station id', () => {
    const link = parseChargerLink('https://Acme.com:8443/portal/qr/CS%2D1/1/abc/v1/');
    expect(link).toMatchObject({
      kind: 'dynamic',
      host: 'acme.com',
      stationId: 'CS-1',
      evseId: 1,
      browserUrl: 'https://Acme.com:8443/portal/web/qr/CS%2D1/1/abc/v1/',
    });
  });

  it('leaves out invalid limits and ignores a repeated or valueless parameter', () => {
    const link = parseChargerLink(
      `${QR}?maxenergy=-1&maxtime=abc&maxcost=&maxcost=5&flag&a+b=c%20d`,
    );
    expect(link).toMatchObject({ kind: 'dynamic', limits: {} });
  });

  it('refuses malformed dynamic links', () => {
    for (const bad of [
      'https://portal.acme.com/qr/CS 1/2/abc/v1',
      'https://portal.acme.com/qr/CS-1/0/abc/v1',
      'https://portal.acme.com/qr/CS-1/x/abc/v1',
      'https://portal.acme.com/qr/CS-1/2/%E0%A4%A/v1',
      'https://portal.acme.com/qr/CS-1/2//v1',
      'https://portal.acme.com/qr/CS-1/2/abc/',
    ]) {
      expect(parseChargerLink(bad)).toBeNull();
    }
  });

  it('parses a static charger link with and without a connector', () => {
    expect(parseChargerLink('https://portal.acme.com/charge/CS-1/3?x=1')).toEqual({
      kind: 'static',
      url: 'https://portal.acme.com/charge/CS-1/3?x=1',
      browserUrl: 'https://portal.acme.com/web/charge/CS-1/3?x=1',
      host: 'portal.acme.com',
      stationId: 'CS-1',
      evseId: '3',
    });
    expect(parseChargerLink('http://192.168.1.5:7101/charge/CS-1')).toMatchObject({
      kind: 'static',
      host: '192.168.1.5',
      evseId: null,
    });
    expect(parseChargerLink('https://portal.acme.com/charge/CS-1/a%20b')).toMatchObject({
      evseId: null,
    });
  });

  it('refuses other URLs, schemes, user info and malformed hosts', () => {
    for (const bad of [
      'not a url',
      'evtivity://charge/CS-1',
      'ftp://portal.acme.com/charge/CS-1',
      'https://portal.acme.com/account',
      'https://portal.acme.com/charge/%E0%A4%A',
      'https://portal.acme.com/charge/CS%201',
      'https://evil.com#@portal.acme.com/charge/CS-1',
      'https://portal.acme.com@evil.com/charge/CS-1',
      'https://.acme.com/charge/CS-1',
      'https://acme..com/charge/CS-1',
      'https://acme.com./charge/CS-1',
    ]) {
      expect(parseChargerLink(bad)).toBeNull();
    }
  });
});

describe('hosts', () => {
  it('reads the host of an http(s) URL', () => {
    expect(hostOf('https://Portal.Acme.com/x')).toBe('portal.acme.com');
    expect(hostOf('mailto:a@b.c')).toBeNull();
    expect(hostOf(null)).toBeNull();
    expect(hostOf(undefined)).toBeNull();
  });

  it('allows the link domains plus the portal host of the CSMS', () => {
    expect(allowedHosts(['Portal.Acme.com'], 'http://192.168.1.5:7101')).toEqual([
      'portal.acme.com',
      '192.168.1.5',
    ]);
    expect(allowedHosts(['portal.acme.com'], 'https://portal.acme.com')).toEqual([
      'portal.acme.com',
    ]);
    expect(allowedHosts([], undefined)).toEqual([]);
  });
});

describe('qrLimits', () => {
  it('rounds energy and time and keeps the cost', () => {
    expect(
      qrLimits(
        new Map([
          ['maxenergy', '1.6'],
          ['maxcost', '0.5'],
        ]),
      ),
    ).toEqual({
      maxEnergyWh: 2,
      maxCost: 0.5,
    });
  });
});

describe('qrLinkStep', () => {
  const dynamic = parseChargerLink(QR) as ChargerLink;
  const staticLink = parseChargerLink('https://portal.acme.com/charge/CS-1/1') as ChargerLink;
  const base: QrLinkInput = {
    link: dynamic,
    allowed: ['portal.acme.com'],
    receivedAt: 1_000,
    now: 2_000,
    check: { status: 'idle' },
    auth: 'authenticated',
  };
  const valid = { status: 'valid', stationId: 'CS-1000', evseId: 2 } as const;

  it('stops a malformed link, another host and an old link before any check', () => {
    expect(qrLinkStep({ ...base, link: null })).toBe('malformed');
    expect(qrLinkStep({ ...base, allowed: ['other.com'], check: valid })).toBe('blocked_host');
    expect(qrLinkStep({ ...base, now: 1_000 + QR_LINK_TTL_MS + 1, check: valid })).toBe('expired');
    expect(qrLinkStep({ ...base, now: 1_000 + QR_LINK_TTL_MS })).toBe('checking');
  });

  it('waits for the code check and stops on offline or invalid', () => {
    expect(qrLinkStep(base)).toBe('checking');
    expect(qrLinkStep({ ...base, check: { status: 'pending' } })).toBe('checking');
    expect(qrLinkStep({ ...base, check: { status: 'offline' } })).toBe('offline');
    expect(qrLinkStep({ ...base, check: { status: 'invalid', reason: 'invalid_totp' } })).toBe(
      'invalid',
    );
  });

  it('refuses a valid reply for another station or connector', () => {
    expect(qrLinkStep({ ...base, check: { ...valid, stationId: 'CS-2' } })).toBe('invalid');
    expect(qrLinkStep({ ...base, check: { ...valid, evseId: 3 } })).toBe('invalid');
  });

  it('sends a checked code to the station or the sign-in and guest choice', () => {
    expect(qrLinkStep({ ...base, check: valid })).toBe('go_to_station');
    expect(qrLinkStep({ ...base, check: valid, auth: 'unauthenticated' })).toBe('sign_in_or_guest');
    expect(qrLinkStep({ ...base, check: valid, auth: 'loading' })).toBe('checking');
  });

  it('needs no code check for a static link', () => {
    expect(qrLinkStep({ ...base, link: staticLink })).toBe('go_to_station');
    expect(qrLinkStep({ ...base, link: staticLink, auth: 'unauthenticated' })).toBe(
      'sign_in_or_guest',
    );
  });

  it('checks a dynamic, allowed, fresh link once', () => {
    expect(shouldCheck(base)).toBe(true);
    expect(shouldCheck({ ...base, check: { status: 'pending' } })).toBe(false);
    expect(shouldCheck({ ...base, check: valid })).toBe(false);
    expect(shouldCheck({ ...base, allowed: [] })).toBe(false);
    expect(shouldCheck({ ...base, now: 1_000 + QR_LINK_TTL_MS + 1 })).toBe(false);
    expect(shouldCheck({ ...base, link: staticLink })).toBe(false);
    expect(shouldCheck({ ...base, link: null })).toBe(false);
  });
});

describe('stationParams', () => {
  it('carries the station and connector only, never a checked state or limits', () => {
    const link = parseChargerLink(`${QR}?maxenergy=20000&maxtime=60&maxcost=9.5`) as ChargerLink;
    expect(stationParams(link)).toEqual({ stationId: 'CS-1000', evseId: '2' });
    expect(stationParams(parseChargerLink('https://a.com/charge/CS-1/4') as ChargerLink)).toEqual({
      stationId: 'CS-1',
      evseId: '4',
    });
    expect(stationParams(parseChargerLink('https://a.com/charge/CS-1') as ChargerLink)).toEqual({
      stationId: 'CS-1',
    });
  });
});

describe('systemLinkRoute', () => {
  it('opens the QR link screen for a charger link on a link domain', () => {
    expect(systemLinkRoute(`${QR}?maxcost=5`, ['Portal.Acme.com'])).toBe(
      `/qr-link?url=${encodeURIComponent(`${QR}?maxcost=5`)}`,
    );
  });

  it.each(['/qr/CS-1000', '/qr/', '/charge/', '/charge/%00'])(
    'opens the QR link screen for the broken charger link %s, which says so',
    (path) => {
      const url = `https://portal.acme.com${path}`;
      expect(parseChargerLink(url)).toBeNull();
      expect(systemLinkRoute(url, ['portal.acme.com'])).toBe(
        `/qr-link?url=${encodeURIComponent(url)}`,
      );
    },
  );

  it('keeps every other link as it is', () => {
    expect(systemLinkRoute(QR, ['other.com'])).toBe(QR);
    expect(systemLinkRoute('evtivity://session/1', ['portal.acme.com'])).toBe(
      'evtivity://session/1',
    );
    expect(systemLinkRoute('https://portal.acme.com/reset-password?t=1', ['portal.acme.com'])).toBe(
      'https://portal.acme.com/reset-password?t=1',
    );
  });
});

describe('guestBrowserUrl', () => {
  it('opens the browser-only page over https', () => {
    const link = parseChargerLink(QR) as ChargerLink;
    expect(guestBrowserUrl(link, undefined)).toBe(
      'https://portal.acme.com/web/qr/CS-1000/2/aHicux89/v1',
    );
  });

  it('opens http only on the portal host the CSMS reports', () => {
    const lan = parseChargerLink('http://192.168.1.5:7101/charge/CS-1/1') as ChargerLink;
    expect(guestBrowserUrl(lan, 'http://192.168.1.5:7101')).toBe(
      'http://192.168.1.5:7101/web/charge/CS-1/1',
    );
    expect(guestBrowserUrl(lan, 'https://portal.acme.com')).toBeNull();
    expect(guestBrowserUrl(lan, 'https://192.168.1.5:7101')).toBeNull();
    expect(guestBrowserUrl(lan, null)).toBeNull();
  });
});

describe('scannerLinkUrl', () => {
  it('sends every http(s) charger link to the QR link screen, static ones included', () => {
    expect(scannerLinkUrl(`${QR}#x`)).toBe(QR);
    expect(scannerLinkUrl('https://other.net/charge/CS-1/1')).toBe(
      'https://other.net/charge/CS-1/1',
    );
  });

  it('refuses anything that is not an http(s) charger link', () => {
    for (const bad of ['evtivity://charge/CS-1', 'CS-1', 'https://portal.acme.com/account']) {
      expect(scannerLinkUrl(bad)).toBeNull();
    }
  });
});
