// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { BRAND } from '@/lib/config';
import { QR_LINK_ROUTE_PREFIX, systemLinkRoute } from '@/lib/qr-link';
import { useQrLinkStore } from '@/lib/qr-link-store';

/**
 * Expo Router hook for every link the system hands the app (cold start with
 * `initial` true, a running app with false). A charger link on one of the
 * brand's portal hosts (a station QR code, a static charger link) opens the QR
 * link screen with the original URL, and is also kept in the memory store so
 * a cold start through the lock or the legal gate never loses it. Any other
 * link keeps its path.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const route = systemLinkRoute(path, BRAND.linkDomains ?? []);
    if (route.startsWith(QR_LINK_ROUTE_PREFIX)) {
      const url = decodeURIComponent(route.slice(QR_LINK_ROUTE_PREFIX.length));
      useQrLinkStore.getState().receive(url, Date.now());
    }
    return route;
  } catch {
    return path;
  }
}
