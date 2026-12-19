// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { create } from 'zustand';
import { QR_LINK_TTL_MS, type QrCheck } from './qr-link';

// The charger link the app was opened with, and the code check reply for it.
// Memory only, never persisted: a restart never replays a one-time code, and
// everything is dropped after QR_LINK_TTL_MS. It carries a link across the
// cold start spinner, the biometric lock, the legal gate and sign-in, so the
// QR link screen continues without a second code check.

export interface PendingQrLink {
  url: string;
  receivedAt: number;
  check: QrCheck;
}

interface QrLinkState {
  pending: PendingQrLink | null;
  /** A link arrived (system link or scanner): replaces any earlier one. */
  receive: (url: string, now: number) => void;
  /** Records the code check reply for the pending link of that URL. */
  setCheck: (url: string, check: QrCheck) => void;
  /** The pending link while fresh; an old one is dropped and null returned. */
  current: (now: number) => PendingQrLink | null;
  clear: () => void;
}

export const useQrLinkStore = create<QrLinkState>((set, get) => ({
  pending: null,
  receive: (url, now) => {
    const pending = get().pending;
    // The same link again (a repeated system event) keeps its check.
    if (pending?.url === url && now - pending.receivedAt <= QR_LINK_TTL_MS) return;
    set({ pending: { url, receivedAt: now, check: { status: 'idle' } } });
  },
  setCheck: (url, check) => {
    const pending = get().pending;
    if (pending?.url !== url) return;
    set({ pending: { ...pending, check } });
  },
  current: (now) => {
    const pending = get().pending;
    if (pending == null) return null;
    if (now - pending.receivedAt > QR_LINK_TTL_MS) {
      set({ pending: null });
      return null;
    }
    return pending;
  },
  clear: () => set({ pending: null }),
}));
