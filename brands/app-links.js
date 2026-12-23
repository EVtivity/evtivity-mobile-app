// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Portal links that open the app: iOS Universal Links and Android App Links on
// the operator's portal domain. Plain JavaScript like the brand registry, so
// app.config.ts and scripts/app-links.mjs load it without TypeScript.
//
// The QR code on a station and the static charger link keep the portal https
// URL. A phone opens the app only when the build lists the portal host here
// and the host serves the two association files the CSMS builds from the
// deployment settings mobile.app.iosAppIds and mobile.app.androidAppLinks.
// Without that, the phone opens the web portal.

/** Portal paths that open the app (the CSMS serves the same list). */
const APP_LINK_PATH_PREFIXES = ['/qr/', '/charge/'];

// A bare DNS host name: labels of letters, digits and hyphens, at least one dot.
const HOST_RE =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const TEAM_ID_RE = /^[A-Z0-9]{10}$/;
const FINGERPRINT_RE = /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/;

/**
 * The brand's link hosts, lowercased and unique. Throws on a value that is not
 * a bare host name (no scheme, port, path or IP address), so a wrong entry
 * fails the build instead of shipping a link that never opens the app.
 */
function appLinkHosts(brand) {
  const out = [];
  for (const raw of brand.linkDomains || []) {
    const host = String(raw).trim().toLowerCase();
    if (!HOST_RE.test(host)) {
      throw new Error(
        `Brand ${brand.slug}: linkDomains entry "${raw}" must be a bare host name such as portal.example.com (no https://, port or path)`,
      );
    }
    if (!out.includes(host)) out.push(host);
  }
  return out;
}

/** ios.associatedDomains for the brand (empty without link hosts). */
function iosAssociatedDomains(brand) {
  return appLinkHosts(brand).map((host) => `applinks:${host}`);
}

/** android.intentFilters for the brand (empty without link hosts). */
function androidAppLinkIntentFilters(brand) {
  const hosts = appLinkHosts(brand);
  if (hosts.length === 0) return [];
  return [
    {
      action: 'VIEW',
      autoVerify: true,
      data: hosts.flatMap((host) =>
        APP_LINK_PATH_PREFIXES.map((pathPrefix) => ({ scheme: 'https', host, pathPrefix })),
      ),
      category: ['BROWSABLE', 'DEFAULT'],
    },
  ];
}

/**
 * The CSMS deployment setting values for the given brands: the iOS app ids
 * (team id and bundle id) and the Android packages with their signing
 * certificate fingerprints. Brands without link hosts are left out. Throws on
 * a brand with link hosts but no team id or no fingerprint.
 */
function appLinkSettings(brandList) {
  const iosAppIds = [];
  const androidAppLinks = [];
  for (const brand of brandList) {
    if (appLinkHosts(brand).length === 0) continue;
    const teamId = String(brand.appleTeamId || '').trim();
    if (!TEAM_ID_RE.test(teamId)) {
      throw new Error(`Brand ${brand.slug}: appleTeamId must be the 10 character Apple team id`);
    }
    const prints = (brand.androidSha256CertFingerprints || []).map((p) =>
      String(p).trim().toUpperCase(),
    );
    if (prints.length === 0 || !prints.every((p) => FINGERPRINT_RE.test(p))) {
      throw new Error(
        `Brand ${brand.slug}: androidSha256CertFingerprints needs at least one SHA-256 fingerprint (32 hex bytes separated by colons)`,
      );
    }
    const appId = `${teamId}.${brand.iosBundleId}`;
    if (!iosAppIds.includes(appId)) iosAppIds.push(appId);
    if (!androidAppLinks.some((link) => link.packageName === brand.androidPackage)) {
      androidAppLinks.push({
        packageName: brand.androidPackage,
        sha256CertFingerprints: [...new Set(prints)],
      });
    }
  }
  return {
    'mobile.app.iosAppIds': iosAppIds,
    'mobile.app.androidAppLinks': androidAppLinks,
  };
}

module.exports = {
  APP_LINK_PATH_PREFIXES,
  appLinkHosts,
  iosAssociatedDomains,
  androidAppLinkIntentFilters,
  appLinkSettings,
};
