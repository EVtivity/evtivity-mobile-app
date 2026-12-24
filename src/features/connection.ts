// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { AppState } from 'react-native';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useConnection } from '@/lib/connection';
import { sendWaitingGoodbyes } from '@/lib/goodbye';
import { queryClient } from '@/lib/query';

export const PROBE_INTERVAL_MS = 5_000;

/** Asks the server for a sign of life. api.ts reports the result. */
export function probeConnection(): Promise<unknown> {
  return api.get('/v1/version').catch(() => undefined);
}

/**
 * Recovers from a lost connection by itself. While the server cannot be
 * reached it is asked again every few seconds, because most screens ask only
 * once. When it answers, everything on the screen that failed is read again.
 */
export function useConnectionWatch(): void {
  const offline = useConnection((s) => s.offline);
  // Signed in, but the app started without the server and has no profile yet.
  const profileMissing = useAuth(
    (s) => s.status === 'authenticated' && s.driver == null && s.legal === 'clear',
  );
  const loadProfile = useAuth((s) => s.loadProfile);

  React.useEffect(() => {
    if (!offline && !profileMissing) return;
    const h = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      if (profileMissing) void loadProfile();
      else void probeConnection();
    }, PROBE_INTERVAL_MS);
    return () => clearInterval(h);
  }, [offline, profileMissing, loadProfile]);

  const wasOffline = React.useRef(offline);
  React.useEffect(() => {
    if (wasOffline.current && !offline) {
      void sendWaitingGoodbyes();
      void queryClient.refetchQueries({
        type: 'active',
        predicate: (q) => q.state.status === 'error' || q.state.fetchFailureCount > 0,
      });
    }
    wasOffline.current = offline;
  }, [offline]);
}
