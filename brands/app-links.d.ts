// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Type surface for brands/app-links.js.

import type { Brand } from './index';

export declare const APP_LINK_PATH_PREFIXES: readonly string[];
export declare function appLinkHosts(brand: Brand): string[];
export declare function iosAssociatedDomains(brand: Brand): string[];
export declare function androidAppLinkIntentFilters(brand: Brand): {
  action: string;
  autoVerify: boolean;
  data: { scheme: string; host: string; pathPrefix: string }[];
  category: string[];
}[];
export declare function appLinkSettings(brands: Brand[]): {
  'mobile.app.iosAppIds': string[];
  'mobile.app.androidAppLinks': { packageName: string; sha256CertFingerprints: string[] }[];
};
