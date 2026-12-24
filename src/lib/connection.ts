// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { create } from 'zustand';

interface ConnectionState {
  /** The last request got no answer of the server. */
  offline: boolean;
  /** When the server last answered, null before the first answer. */
  lastContactAt: number | null;
}

/**
 * Whether the server can be reached, from the requests the app makes anyway
 * (api.ts reports every one). The screens keep their last values and show one
 * line while `offline` is on (ConnectionNotice).
 */
export const useConnection = create<ConnectionState>(() => ({
  offline: false,
  lastContactAt: null,
}));

export function reportContact(): void {
  useConnection.setState({ offline: false, lastContactAt: Date.now() });
}

export function reportNoContact(): void {
  if (!useConnection.getState().offline) useConnection.setState({ offline: true });
}
