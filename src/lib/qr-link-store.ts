// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { create } from 'zustand';
import { QR_LINK_TTL_MS, type QrCheck, type QrLimits } from './qr-link';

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

/**
 * A dynamic QR code the CSMS called valid, for the station screen: the
 * station and connector from the validate reply, the limits from the
 * validated URL (the reply carries none), and when the check passed. Route
 * params never carry it, so no other link can show a checked state.
 */
export interface CheckedQrCode {
  stationId: string;
  evseId: string;
  limits: QrLimits;
  checkedAt: number;
}

interface QrLinkState {
  pending: PendingQrLink | null;
  checked: CheckedQrCode | null;
  /** Keeps a checked code for the station screen (replaces an earlier one). */
  setChecked: (checked: CheckedQrCode) => void;
  /**
   * The checked code for this station and connector while fresh, consumed:
   * a second call, another station or connector, or an old entry gives null
   * (an old or other entry is dropped too).
   */
  takeChecked: (stationId: string, evseId: string | undefined, now: number) => CheckedQrCode | null;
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
  checked: null,
  setChecked: (checked) => set({ checked }),
  takeChecked: (stationId, evseId, now) => {
    const checked = get().checked;
    if (checked == null) return null;
    set({ checked: null });
    if (now - checked.checkedAt > QR_LINK_TTL_MS || now < checked.checkedAt) return null;
    if (checked.stationId !== stationId || checked.evseId !== evseId) return null;
    return checked;
  },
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

/**
 * The station screen's checked QR code: the store entry for this station and
 * connector, read and consumed once on mount. Route params play no part, so a
 * deep link cannot make the screen show a checked code or limits.
 */
export function useCheckedQrCode(
  stationId: string | undefined,
  evseId: string | undefined,
): CheckedQrCode | null {
  const [checked] = React.useState(() =>
    useQrLinkStore.getState().takeChecked(stationId ?? '', evseId, Date.now()),
  );
  return checked;
}
