// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { useQrLinkStore } from '../qr-link-store';
import { QR_LINK_TTL_MS } from '../qr-link';

const URL_A = 'https://portal.acme.com/qr/CS-1/1/abc/v1';
const URL_B = 'https://portal.acme.com/qr/CS-1/1/def/v1';

describe('useQrLinkStore', () => {
  beforeEach(() => useQrLinkStore.getState().clear());

  it('keeps the received link with an idle check', () => {
    useQrLinkStore.getState().receive(URL_A, 100);
    expect(useQrLinkStore.getState().current(200)).toEqual({
      url: URL_A,
      receivedAt: 100,
      check: { status: 'idle' },
    });
  });

  it('records a check only for the pending URL and keeps it on a repeated event', () => {
    const s = useQrLinkStore.getState();
    s.receive(URL_A, 100);
    s.setCheck(URL_B, { status: 'offline' });
    expect(useQrLinkStore.getState().pending?.check).toEqual({ status: 'idle' });
    s.setCheck(URL_A, { status: 'valid', stationId: 'CS-1', evseId: 1 });
    s.receive(URL_A, 150);
    expect(useQrLinkStore.getState().pending).toMatchObject({
      receivedAt: 100,
      check: { status: 'valid' },
    });
  });

  it('replaces the link with a new one and a check with nothing pending is ignored', () => {
    const s = useQrLinkStore.getState();
    s.setCheck(URL_A, { status: 'offline' });
    expect(useQrLinkStore.getState().pending).toBeNull();
    s.receive(URL_A, 100);
    s.receive(URL_B, 120);
    expect(useQrLinkStore.getState().pending).toMatchObject({ url: URL_B, receivedAt: 120 });
  });

  it('drops an old link, also when the same URL comes again', () => {
    const s = useQrLinkStore.getState();
    s.receive(URL_A, 0);
    s.setCheck(URL_A, { status: 'valid', stationId: 'CS-1', evseId: 1 });
    s.receive(URL_A, QR_LINK_TTL_MS + 1);
    expect(useQrLinkStore.getState().pending?.check).toEqual({ status: 'idle' });
    expect(s.current(QR_LINK_TTL_MS + 1)).not.toBeNull();
    expect(s.current(2 * QR_LINK_TTL_MS + 2)).toBeNull();
    expect(useQrLinkStore.getState().pending).toBeNull();
    expect(s.current(0)).toBeNull();
  });
});

describe('checked QR code for the station screen', () => {
  const entry = {
    stationId: 'CS-1',
    evseId: '2',
    limits: { maxEnergyWh: 20000 },
    checkedAt: 1_000,
  };

  beforeEach(() => useQrLinkStore.setState({ checked: null }));

  it('gives a fresh matching entry once', () => {
    useQrLinkStore.getState().setChecked(entry);
    expect(useQrLinkStore.getState().takeChecked('CS-1', '2', 2_000)).toEqual(entry);
    expect(useQrLinkStore.getState().takeChecked('CS-1', '2', 2_000)).toBeNull();
  });

  it('gives nothing for another station or connector, and drops the entry', () => {
    useQrLinkStore.getState().setChecked(entry);
    expect(useQrLinkStore.getState().takeChecked('CS-9', '2', 2_000)).toBeNull();
    expect(useQrLinkStore.getState().checked).toBeNull();
    useQrLinkStore.getState().setChecked(entry);
    expect(useQrLinkStore.getState().takeChecked('CS-1', undefined, 2_000)).toBeNull();
  });

  it('gives nothing for an old entry or a clock before the check', () => {
    useQrLinkStore.getState().setChecked(entry);
    expect(
      useQrLinkStore.getState().takeChecked('CS-1', '2', 1_000 + QR_LINK_TTL_MS + 1),
    ).toBeNull();
    useQrLinkStore.getState().setChecked(entry);
    expect(useQrLinkStore.getState().takeChecked('CS-1', '2', 999)).toBeNull();
  });

  it('gives nothing without an entry', () => {
    expect(useQrLinkStore.getState().takeChecked('CS-1', '2', 2_000)).toBeNull();
  });
});
