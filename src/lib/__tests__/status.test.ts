// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import {
  portDisplayStatus,
  connectorStatusLabel,
  isStartable,
  isCableDetected,
  isEvseSelectable,
  portReservable,
  sessionState,
  connectorStatusColor,
  type SelectableEvse,
} from '@/lib/status';
import type { ConnectorStatus } from '@/lib/types';

describe('connectorStatusLabel', () => {
  it('title-cases each underscore-separated word', () => {
    expect(connectorStatusLabel('ev_connected')).toBe('Ev Connected');
    expect(connectorStatusLabel('available')).toBe('Available');
  });
});

describe('isStartable', () => {
  it('allows the startable statuses', () => {
    for (const s of ['available', 'occupied', 'preparing', 'ev_connected', 'finishing'] as const) {
      expect(isStartable(s)).toBe(true);
    }
  });
  it('rejects others', () => {
    expect(isStartable('faulted')).toBe(false);
  });
});

describe('isEvseSelectable', () => {
  const evse = (
    status: ConnectorStatus,
    reservation: 'none' | 'other' | 'me' = 'none',
  ): SelectableEvse => ({
    connectors: [{ status }],
    reserved: reservation !== 'none',
    reservedByMe: reservation === 'me',
  });
  const online = { isOnline: true, maintenanceActive: false };

  it('selects an available, unreserved connector', () => {
    expect(isEvseSelectable(evse('available'), online)).toBe(true);
  });
  it('rejects a non-startable connector', () => {
    expect(isEvseSelectable(evse('faulted'), online)).toBe(false);
  });
  it('rejects an EVSE without connectors', () => {
    expect(isEvseSelectable({ connectors: [], reserved: false, reservedByMe: false }, online)).toBe(
      false,
    );
  });
  it('rejects when offline', () => {
    expect(isEvseSelectable(evse('available'), { ...online, isOnline: false })).toBe(false);
  });
  it('rejects when maintenance is active', () => {
    expect(isEvseSelectable(evse('available'), { ...online, maintenanceActive: true })).toBe(false);
  });
  it('rejects a connector reserved by another driver even when startable', () => {
    expect(isEvseSelectable(evse('preparing', 'other'), online)).toBe(false);
    expect(isEvseSelectable(evse('available', 'other'), online)).toBe(false);
  });
  it('allows a connector reserved for the current driver', () => {
    expect(isEvseSelectable(evse('preparing', 'me'), online)).toBe(true);
    expect(isEvseSelectable(evse('reserved', 'me'), online)).toBe(true);
  });
});

describe('isCableDetected', () => {
  it('returns false for null', () => {
    expect(isCableDetected(null)).toBe(false);
  });
  it('detects a plugged-in cable', () => {
    expect(isCableDetected('charging')).toBe(true);
  });
  it('returns false when unplugged', () => {
    expect(isCableDetected('available')).toBe(false);
  });
});

// The list and the page of a session read the same function, the portal the same rules.
describe('sessionState', () => {
  const idleStartedAt = '2026-12-27T00:00:00Z';
  it.each([
    [{ status: 'active' }, 'status.charging', false],
    [{ status: 'active', idleStartedAt }, 'status.idle', false],
    [{ status: 'active', pausedBy: 'charger' as const }, 'connectorStatus.suspended_evse', false],
    [{ status: 'completed', stoppedReason: 'Local' }, 'sessionStatus.completed', false],
    [{ status: 'completed', stoppedReason: 'GroundFault' }, 'charge.detail.endedByFault', true],
    [{ status: 'faulted' }, 'sessionStatus.faulted', true],
    [{ status: 'failed' }, 'sessionStatus.failed', true],
  ])('%j: %s, wrong %s', (session, labelKey, wrong) => {
    expect(sessionState(session)).toMatchObject({ labelKey, wrong });
  });
});

describe('connectorStatusColor', () => {
  const cases: [ConnectorStatus | string, string][] = [
    ['available', 'bg-green-500'],
    ['finishing', 'bg-violet-500'],
    ['occupied', 'bg-blue-500'],
    ['charging', 'bg-blue-500'],
    ['discharging', 'bg-blue-500'],
    ['preparing', 'bg-cyan-500'],
    ['ev_connected', 'bg-cyan-500'],
    ['reserved', 'bg-orange-500'],
    ['suspended_ev', 'bg-yellow-500'],
    ['suspended_evse', 'bg-yellow-500'],
    ['idle', 'bg-yellow-500'],
    ['faulted', 'bg-red-500'],
    ['unavailable', 'bg-red-500'],
    ['anything-else', 'bg-red-500'],
  ];
  it.each(cases)('maps %s to %s', (status, expected) => {
    expect(connectorStatusColor(status)).toBe(expected);
  });
});

describe('portDisplayStatus', () => {
  it('never calls a port Available that cannot be used', () => {
    expect(portDisplayStatus('available', false)).toBe('unavailable');
    expect(portDisplayStatus('available', true)).toBe('available');
    expect(portDisplayStatus('charging', false)).toBe('charging');
  });
});

describe('portReservable', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const hours = (n: number): number => now + n * 3_600_000;
  const online = { isOnline: true, maintenanceActive: false };
  const port = (over: Partial<SelectableEvse> = {}): SelectableEvse => ({
    connectors: [{ status: 'available' }, { status: 'available' }],
    reserved: false,
    reservedByMe: false,
    ...over,
  });
  const at = (startsAt: number | null): Parameters<typeof portReservable>[2] => ({
    startsAt,
    now,
    busyCheckHours: 3,
  });
  const charging = port({ connectors: [{ status: 'available' }, { status: 'charging' }] });
  const held = port({ reserved: true, reservationExpiresAt: new Date(hours(4)).toISOString() });

  it.each<[string, SelectableEvse, number | null, string]>([
    ['a free port now', port(), null, 'yes'],
    ['a free port soon', port(), hours(1), 'yes'],
    ['a port with a car now', charging, null, 'later_only'],
    ['a port with a car soon', charging, hours(2.9), 'later_only'],
    ['a port with a car later', charging, hours(3), 'busy_now'],
    ['a reserved port before the reservation ends', held, hours(3.5), 'later_only'],
    ['a reserved port after it', held, hours(4), 'busy_now'],
    [
      'a port only reserved, from the end of the reservation on',
      port({
        connectors: [{ status: 'available' }, { status: 'reserved' }],
        reserved: true,
        reservationExpiresAt: new Date(hours(1)).toISOString(),
      }),
      hours(1),
      'busy_now',
    ],
    [
      'a reserved port with a car, soon after the reservation',
      port({
        connectors: [{ status: 'charging' }],
        reserved: true,
        reservationExpiresAt: new Date(hours(1)).toISOString(),
      }),
      hours(1),
      'later_only',
    ],
    ['a reservation without a known end', port({ reserved: true }), hours(3), 'busy_now'],
  ])('%s', (_name, evse, startsAt, expected) => {
    expect(portReservable(evse, online, at(startsAt))).toBe(expected);
  });

  it.each([
    { ...online, isOnline: false },
    { ...online, maintenanceActive: true },
    { ...online, stationUnavailable: true },
  ])('never at a charger that cannot charge: %p', (charger) => {
    expect(portReservable(port(), charger, at(null))).toBe('no');
    expect(isEvseSelectable(port(), charger)).toBe(false);
  });
});
