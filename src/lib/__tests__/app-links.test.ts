// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Portal links that open the app: the brand link fields (brands/app-links.js),
// what app.config.ts derives from them, and the CSMS setting values that
// scripts/app-links.mjs prints.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { Brand } from '@brands/index';
import { defaultBrand } from '@brands/index';
import {
  androidAppLinkIntentFilters,
  appLinkHosts,
  appLinkSettings,
  iosAssociatedDomains,
} from '@brands/app-links';

const FP = Array.from({ length: 32 }, () => 'ab').join(':');
const acme: Brand = {
  ...defaultBrand,
  slug: 'acme',
  iosBundleId: 'com.acme.charge',
  androidPackage: 'com.acme.charge',
  linkDomains: [' Portal.Acme.com ', 'portal.acme.com', 'charge.acme.de'],
  appleTeamId: 'ABCDE12345',
  androidSha256CertFingerprints: [FP, FP.toUpperCase()],
};

describe('brand link hosts', () => {
  it('normalizes the hosts and derives the native config', () => {
    expect(appLinkHosts(acme)).toEqual(['portal.acme.com', 'charge.acme.de']);
    expect(iosAssociatedDomains(acme)).toEqual([
      'applinks:portal.acme.com',
      'applinks:charge.acme.de',
    ]);
    expect(androidAppLinkIntentFilters(acme)).toEqual([
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          { scheme: 'https', host: 'portal.acme.com', pathPrefix: '/qr/' },
          { scheme: 'https', host: 'portal.acme.com', pathPrefix: '/charge/' },
          { scheme: 'https', host: 'charge.acme.de', pathPrefix: '/qr/' },
          { scheme: 'https', host: 'charge.acme.de', pathPrefix: '/charge/' },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ]);
  });

  it('keeps a brand without link hosts as today', () => {
    expect(appLinkHosts(defaultBrand)).toEqual([]);
    expect(iosAssociatedDomains(defaultBrand)).toEqual([]);
    expect(androidAppLinkIntentFilters(defaultBrand)).toEqual([]);
  });

  it('fails the build on a host that is not a bare host name', () => {
    for (const bad of [
      'https://portal.acme.com',
      'portal.acme.com:443',
      'portal.acme.com/x',
      'localhost',
      '192.168.1.5',
      '',
    ]) {
      expect(() => appLinkHosts({ ...acme, linkDomains: [bad] })).toThrow(/bare host name/);
    }
  });
});

describe('app.config.ts', () => {
  const load = (brand: Brand) => {
    jest.resetModules();
    jest.doMock('../../../brands/index', () => ({ resolveBrand: () => brand }));

    const mod = require('../../../app.config') as {
      default: (ctx: { config: Record<string, unknown> }) => Record<string, any>;
    };
    return mod.default({ config: {} });
  };

  it('adds associated domains, verified intent filters and the runtime hosts for link domains', () => {
    const cfg = load(acme);
    expect(cfg.ios.associatedDomains).toEqual([
      'applinks:portal.acme.com',
      'applinks:charge.acme.de',
    ]);
    expect(cfg.android.intentFilters[0].autoVerify).toBe(true);
    expect(cfg.extra.brand.linkDomains).toEqual(['portal.acme.com', 'charge.acme.de']);
  });

  it('adds nothing for a brand without link domains', () => {
    const cfg = load(defaultBrand);
    expect(cfg.ios.associatedDomains).toBeUndefined();
    expect(cfg.android.intentFilters).toBeUndefined();
    expect(cfg.extra.brand.linkDomains).toEqual([]);
  });
});

describe('CSMS setting values', () => {
  it('lists each build once with its app id and fingerprints', () => {
    expect(appLinkSettings([acme, acme, defaultBrand])).toEqual({
      'mobile.app.iosAppIds': ['ABCDE12345.com.acme.charge'],
      'mobile.app.androidAppLinks': [
        { packageName: 'com.acme.charge', sha256CertFingerprints: [FP.toUpperCase()] },
      ],
    });
  });

  it('refuses a linked brand without a team id or a fingerprint', () => {
    expect(() => appLinkSettings([{ ...acme, appleTeamId: 'abc' }])).toThrow(/appleTeamId/);
    expect(() => appLinkSettings([{ ...acme, androidSha256CertFingerprints: [] }])).toThrow(
      /androidSha256CertFingerprints/,
    );
    expect(() => appLinkSettings([{ ...acme, androidSha256CertFingerprints: ['AB:CD'] }])).toThrow(
      /androidSha256CertFingerprints/,
    );
  });

  it('npm run app-links exits 2 while no brand lists link domains', () => {
    const script = path.join(__dirname, '../../../scripts/app-links.mjs');
    let code = 0;
    try {
      execFileSync('node', [script, '--all'], { stdio: 'pipe' });
    } catch (err) {
      code = (err as { status: number }).status;
    }
    expect(code).toBe(2);
  });
});
