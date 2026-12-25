// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { ConnectorStatus, PausedBy } from './types';

// English fallback label for a connector status. Used as the i18n default value
// so a missing translation key degrades to readable text, never the raw key.
export function connectorStatusLabel(status: ConnectorStatus): string {
  return status
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

// Mirrors @evtivity/lib/evse-status of the CSMS: statuses of a port in use, strongest first.
const IN_USE_ORDER: readonly ConnectorStatus[] = [
  'charging',
  'discharging',
  'suspended_ev',
  'suspended_evse',
  'idle',
  'occupied',
  'ev_connected',
  'preparing',
  'finishing',
];

/**
 * The status of a port from all its connectors, of which one is used at a time:
 * one in use wins, then a reservation, then an available one.
 */
export function evseDisplayStatus(evse: {
  connectors: readonly { status: ConnectorStatus }[];
}): ConnectorStatus {
  const statuses = evse.connectors.map((c) => c.status);
  const order = [...IN_USE_ORDER, 'reserved', 'available', 'faulted'] as const;
  return order.find((status) => statuses.includes(status)) ?? 'unavailable';
}

/** A session runs at the port: it is in use, not broken. */
export function isPortBusy(status: ConnectorStatus): boolean {
  return ['charging', 'discharging', 'suspended_ev', 'suspended_evse', 'idle'].includes(status);
}

// Statuses that allow a remote start (mirrors the API's startable set).
const STARTABLE = new Set<ConnectorStatus>([
  'available',
  'occupied',
  'preparing',
  'ev_connected',
  'finishing',
]);

export function isStartable(status: ConnectorStatus): boolean {
  return STARTABLE.has(status);
}

// The status a port shows: one that reports Available but cannot be used (the
// charger is offline or under maintenance) shows Unavailable, as in the portal.
export function portDisplayStatus(status: ConnectorStatus, usable: boolean): ConnectorStatus {
  return !usable && status === 'available' ? 'unavailable' : status;
}

export interface SelectableEvse {
  connectors: { status: ConnectorStatus }[];
  // An active reservation holds the EVSE.
  reserved: boolean;
  // The signed-in driver holds that reservation. The API never returns the
  // holder's driver id.
  reservedByMe: boolean;
  // When that reservation ends.
  reservationExpiresAt?: string | null;
}

/** What the whole charger allows. */
export interface ChargerState {
  isOnline: boolean;
  maintenanceActive: boolean;
  /** Disabled, a firmware install or a fault (older servers do not say). */
  stationUnavailable?: boolean | undefined;
}

function chargerUsable(charger: ChargerState): boolean {
  return charger.isOnline && !charger.maintenanceActive && charger.stationUnavailable !== true;
}

// Whether the driver can start on an EVSE. Online, a startable connector, and not
// reserved by another driver (a reservation flips the connector to a startable
// status the moment the holder plugs in, so without the reserved-by-other gate
// any driver could start against the holder's plug). Kept identical to the web
// portal's isEvseSelectable so both clients gate selection the same way.
export function isEvseSelectable(evse: SelectableEvse, charger: ChargerState): boolean {
  if (!chargerUsable(charger)) return false;
  const connectorStatus = evseDisplayStatus(evse);
  const reservedByOther = evse.reserved && !evse.reservedByMe;
  return !reservedByOther && (isStartable(connectorStatus) || evse.reservedByMe);
}

/** Nobody uses or holds the port now. */
export function isFreeNow(evse: SelectableEvse): boolean {
  return !evse.reserved && evse.connectors.every((c) => c.status === 'available');
}

export type PortReservable = 'yes' | 'busy_now' | 'later_only' | 'no';

/**
 * Whether the driver can reserve a port for a start, by the rules of the
 * server: a port that is busy or reserved now only for a start after the
 * reservation that holds it and at least `busyCheckHours` away. `startsAt` is
 * null for a reservation for now.
 */
export function portReservable(
  evse: SelectableEvse,
  charger: ChargerState,
  start: { startsAt: number | null; now: number; busyCheckHours: number },
): PortReservable {
  if (!chargerUsable(charger)) return 'no';
  if (isFreeNow(evse)) return 'yes';
  const { startsAt, now, busyCheckHours } = start;
  if (startsAt == null || startsAt - now < busyCheckHours * 3_600_000) return 'later_only';
  // A hold whose end is unknown is left to the overlap check of the server.
  const heldUntil =
    evse.reserved && evse.reservationExpiresAt != null
      ? new Date(evse.reservationExpiresAt).getTime()
      : now;
  return startsAt < heldUntil ? 'later_only' : 'busy_now';
}

// Statuses that mean a cable is physically connected. The pre-start flow uses
// this to detect whether the driver has plugged in (mirrors the portal).
const CABLE_DETECTED = new Set<ConnectorStatus>([
  'preparing',
  'ev_connected',
  'occupied',
  'charging',
  'suspended_ev',
  'suspended_evse',
  'finishing',
]);

export function isCableDetected(status: ConnectorStatus | null): boolean {
  return status != null && CABLE_DETECTED.has(status);
}

/** Who paused a running session that gets no power, null while it charges. */
export function pausedBy(session: {
  status: string;
  pausedBy?: PausedBy | null;
  idleStartedAt?: string | null;
}): PausedBy | null {
  if (session.status !== 'active') return null;
  // An older server says only that the car stopped charging.
  return session.pausedBy ?? (session.idleStartedAt != null ? 'vehicle' : null);
}

/** The words for a paused session, and for one that charges null. */
export function pausedLabelKey(by: PausedBy | null): string | null {
  if (by == null) return null;
  return by === 'charger' ? 'connectorStatus.suspended_evse' : 'status.idle';
}

export type SessionStatus = 'active' | 'completed' | 'failed' | 'pending';

export type SessionTone = 'success' | 'warning' | 'destructive' | 'primary';

// Single source of truth for session status color, mirroring the driver portal's
// SessionDetail pill: charging green, idle amber, faulted/failed red, completed
// (and anything else) the brand primary. `isIdling` only applies on the live
// detail screen; the list has no idle concept. The sessions list and the detail
// pill both derive their color from this so a status looks identical in both.
export function sessionStatusTone(status: string, isIdling = false): SessionTone {
  if (isIdling) return 'warning';
  if (status === 'active') return 'success';
  if (status === 'failed' || status === 'faulted') return 'destructive';
  return 'primary';
}

// Exact session-status colors matching the web driver portal, applied as an
// inline background so mobile matches the portal regardless of the mobile theme.
// The portal's brand primary is blue (completed reads blue), unlike
// the mobile brand primary (green); idle is orange, charging green, faulted red.
export const SESSION_TONE_COLOR: Record<SessionTone, string> = {
  success: 'hsl(160, 84%, 39%)', // charging - green
  warning: 'hsl(38, 92%, 50%)', // idle - orange
  destructive: 'hsl(0, 84%, 60%)', // faulted/failed - red
  primary: 'hsl(221, 83%, 53%)', // completed - blue
};

// Single source of truth for the session status label key. Keeps the sessions
// list row and the session detail pill showing the same word for a status.
export function sessionStatusLabelKey(status: string): string {
  if (status === 'active') return 'status.charging';
  if (status === 'faulted') return 'status.failed';
  return `status.${status}`;
}

// Mirrors the driver portal's connectorStatusClassName: a solid status color per
// connector state (available=green, charging/occupied=blue, preparing=cyan,
// reserved=orange, suspended/idle=yellow, finishing=violet, faulted=red).
export function connectorStatusColor(status: string): string {
  switch (status) {
    case 'available':
      return 'bg-green-500';
    case 'finishing':
      return 'bg-violet-500';
    case 'occupied':
    case 'charging':
    case 'discharging':
      return 'bg-blue-500';
    case 'preparing':
    case 'ev_connected':
      return 'bg-cyan-500';
    case 'reserved':
      return 'bg-orange-500';
    case 'suspended_ev':
    case 'suspended_evse':
    case 'idle':
      return 'bg-yellow-500';
    case 'faulted':
    case 'unavailable':
    default:
      return 'bg-red-500';
  }
}
