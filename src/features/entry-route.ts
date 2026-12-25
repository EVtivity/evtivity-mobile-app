// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { usePathname, useRouter, useSegments } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useQrLinkStore } from '@/lib/qr-link-store';

/**
 * Leads between the sign-in and the app. `ready` is false while a gate stands before the app
 * (the lock, a legal document, the email address): then nothing opens behind it.
 *
 * A charger link outlives all of it. A visitor who scanned a charger and signs in goes on to
 * that charger, not to Home, and a link that arrived while the app started opens once the app
 * is past its gates.
 */
export function useEntryRoute(ready: boolean): void {
  const status = useAuth((s) => s.status);
  const segments = useSegments();
  const pathname = usePathname();
  const router = useRouter();
  const pending = useQrLinkStore((s) => s.pending);
  // Each link opens by itself once for a visitor and once for a driver.
  const opened = React.useRef<string | null>(null);

  const group = segments[0] as string | undefined;
  React.useEffect(() => {
    if (status === 'loading' || (status === 'authenticated' && !ready)) return;
    // The screens are not up yet, right after a gate.
    if (group == null) return;
    const inAuthGroup = group === '(auth)';
    const link = useQrLinkStore.getState().current(Date.now());
    const key = link != null ? `${status} ${link.url}` : null;
    if (link != null && opened.current !== key) {
      opened.current = key;
      if (pathname !== '/qr-link') {
        const to = { pathname: '/qr-link' as const, params: { url: link.url } };
        // From the sign-in back to the screen that sent the visitor there, if it did.
        if (inAuthGroup && status === 'authenticated') router.dismissTo(to);
        else router.push(to);
        return;
      }
    }
    if (status === 'unauthenticated' && !inAuthGroup && group !== 'qr-link') {
      router.replace('/(auth)/login');
    } else if (status === 'authenticated' && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [status, ready, group, pathname, pending, router]);
}
