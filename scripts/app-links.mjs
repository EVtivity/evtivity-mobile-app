#!/usr/bin/env node
// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Prints the CSMS deployment setting values that let portal links open this
// app (iOS Universal Links, Android App Links): mobile.app.iosAppIds and
// mobile.app.androidAppLinks, from the brand's linkDomains, appleTeamId,
// iosBundleId, androidPackage and androidSha256CertFingerprints. Put them in
// the CSMS seed config, the Helm appSettings.mobile.app values or the CDK
// appSettings. The CSMS then serves the two association files on the portal
// host.
//
// Usage: npm run app-links             (the active brand, ACTIVE_BRAND)
//        npm run app-links -- --all    (every registered brand)
// Exit: 0 printed, 1 a brand is missing a value, 2 no brand lists linkDomains.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { brands, resolveBrand } = require('../brands/index.js');
const { appLinkSettings } = require('../brands/app-links.js');

const all = process.argv.includes('--all');
const list = all ? Object.values(brands) : [resolveBrand()];

try {
  const settings = appLinkSettings(list);
  if (settings['mobile.app.iosAppIds'].length === 0) {
    console.error(
      'No brand lists linkDomains: portal links keep opening the browser. Add linkDomains, appleTeamId and androidSha256CertFingerprints to the brand (WHITELABEL.md).',
    );
    process.exit(2);
  }
  console.log(JSON.stringify(settings, null, 2));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
