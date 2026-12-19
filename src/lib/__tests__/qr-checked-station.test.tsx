// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The station screen shows "QR code checked" and the QR limits only from a
// fresh memory store entry the QR link screen wrote after the CSMS check,
// for the same station and connector, once. A deep link with qr=1 and limit
// params shows nothing.

import fs from 'node:fs';
import path from 'node:path';
import { renderHook } from '@testing-library/react-native';
import { QR_LINK_TTL_MS } from '../qr-link';
import { useCheckedQrCode, useQrLinkStore } from '../qr-link-store';

const entry = (checkedAt: number) => ({
  stationId: 'CS-1',
  evseId: '2',
  limits: { maxCost: 5 },
  checkedAt,
});

describe('useCheckedQrCode', () => {
  beforeEach(() => useQrLinkStore.setState({ checked: null, pending: null }));

  it('shows nothing for a deep link without a store entry', async () => {
    const { result } = await renderHook(() => useCheckedQrCode('CS-1', '2'));
    expect(result.current).toBeNull();
  });

  it('shows a validated entry once', async () => {
    useQrLinkStore.getState().setChecked(entry(Date.now()));
    const first = await renderHook(() => useCheckedQrCode('CS-1', '2'));
    expect(first.result.current).toMatchObject({ limits: { maxCost: 5 } });
    await first.rerender({});
    expect(first.result.current).toMatchObject({ limits: { maxCost: 5 } });
    const second = await renderHook(() => useCheckedQrCode('CS-1', '2'));
    expect(second.result.current).toBeNull();
  });

  it('shows nothing without a station id', async () => {
    useQrLinkStore.getState().setChecked(entry(Date.now()));
    const { result } = await renderHook(() => useCheckedQrCode(undefined, '2'));
    expect(result.current).toBeNull();
  });

  it('shows nothing for another station', async () => {
    useQrLinkStore.getState().setChecked(entry(Date.now()));
    const { result } = await renderHook(() => useCheckedQrCode('CS-9', '2'));
    expect(result.current).toBeNull();
  });

  it('shows nothing for an expired entry', async () => {
    useQrLinkStore.getState().setChecked(entry(Date.now() - QR_LINK_TTL_MS - 1));
    const { result } = await renderHook(() => useCheckedQrCode('CS-1', '2'));
    expect(result.current).toBeNull();
  });

  it('the station screen reads the checked state from the store, never from route params', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '../../../app/(tabs)/charge/[stationId]/index.tsx'),
      'utf8',
    );
    expect(src).toContain('useCheckedQrCode(stationId, evseId)');
    expect(src).not.toMatch(/\bmaxenergy\b|\bmaxtime\b|\bmaxcost\b|\bqr\?:|qrLimits\(/);
  });
});
