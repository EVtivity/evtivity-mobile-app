// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import {
  IN_SESSION_STATUSES,
  PLUGGED_IN_STATUSES,
  driverStatusBackground,
  evseDisplayStatus as displayStatusOf,
  isStatusIn,
  portDisplayStatus as displayedPortStatus,
  isStartable,
} from './charger-status.generated';
import {
  driverSessionState,
  driverSessionTone,
  sessionPausedBy,
  type DriverSessionState,
  type DriverTone,
} from './record-status.generated';
import { endedByFault, sessionEndReason } from './session-end-reason.generated';
import type { ConnectorStatus } from './types';

// The rules of a connector status come from the CSMS (`charger-status.generated.ts`); this file
// holds what only the app decides.

export { isStartable };

// English fallback label for a connector status. Used as the i18n default value
// so a missing translation key degrades to readable text, never the raw key.
export function connectorStatusLabel(status: ConnectorStatus): string {
  return status
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * The status of a port from all its connectors, of which one is used at a time:
 * one in use wins, then a reservation, then an available one.
 */
export function evseDisplayStatus(evse: {
  connectors: readonly { status: ConnectorStatus }[];
}): ConnectorStatus {
  return displayStatusOf(evse.connectors.map((c) => c.status)) as ConnectorStatus;
}

/** A session runs at the port: it is in use, not broken. */
export function isPortBusy(status: ConnectorStatus): boolean {
  return isStatusIn(IN_SESSION_STATUSES, status);
}

// The status a port shows: one that reports Available but cannot be used (the
// charger is offline or under maintenance) shows Unavailable, as in the portal.
export function portDisplayStatus(status: ConnectorStatus, usable: boolean): ConnectorStatus {
  return displayedPortStatus(status, usable) as ConnectorStatus;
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
 * server and of the portal (`isEvseSelectable` in its `connector-status.ts`): a
 * port that is only reserved from the end of that reservation on, a port with a
 * car for a start at least `busyCheckHours` away. `startsAt` is null for a
 * reservation for now.
 */
export function portReservable(
  evse: SelectableEvse,
  charger: ChargerState,
  start: { startsAt: number | null; now: number; busyCheckHours: number },
): PortReservable {
  if (!chargerUsable(charger)) return 'no';
  if (isFreeNow(evse)) return 'yes';
  const { startsAt, now, busyCheckHours } = start;
  if (startsAt == null) return 'later_only';
  // A hold whose end is unknown is left to the overlap check of the server.
  if (evse.reserved && evse.reservationExpiresAt != null) {
    if (startsAt < new Date(evse.reservationExpiresAt).getTime()) return 'later_only';
    // Held only by a reservation, no car at it: free from its end on.
    if (evse.connectors.every((c) => c.status === 'available' || c.status === 'reserved')) {
      return 'busy_now';
    }
  }
  return startsAt - now < busyCheckHours * 3_600_000 ? 'later_only' : 'busy_now';
}

/** A car is plugged in: the pre-start flow waits for it (as the portal). */
export function isCableDetected(status: ConnectorStatus | null): boolean {
  return isStatusIn(PLUGGED_IN_STATUSES, status);
}

/** Who paused a running session that gets no power, null while it charges. */
export const pausedBy = sessionPausedBy;

const STATE_I18N: Record<string, string> = {
  charging: 'status.charging',
  paused_by_vehicle: 'status.idle',
  paused_by_charger: 'connectorStatus.suspended_evse',
  ended_by_fault: 'charge.detail.endedByFault',
};

// The colors of the web portal, the same whatever the theme of the app.
const TONE_COLOR: Record<DriverTone, string> = {
  success: 'hsl(160, 84%, 39%)', // charging - green
  warning: 'hsl(38, 92%, 50%)', // paused - orange
  destructive: 'hsl(0, 84%, 60%)', // went wrong - red
  info: 'hsl(221, 83%, 53%)', // completed - blue
  secondary: 'hsl(221, 83%, 53%)',
};

export interface SessionState {
  state: DriverSessionState;
  labelKey: string;
  /** The background of its badge. */
  color: string;
  /** Something went wrong: a fault ended it, or it failed. */
  wrong: boolean;
}

/** What a driver reads about a session and its color, the same in the list and on its page. */
export function sessionState(
  session: Parameters<typeof sessionPausedBy>[0] & { stoppedReason?: string | null | undefined },
): SessionState {
  const state = driverSessionState(
    session,
    endedByFault(sessionEndReason(session.stoppedReason ?? null)),
  );
  const tone = driverSessionTone(state);
  return {
    state,
    labelKey: STATE_I18N[state] ?? `sessionStatus.${state}`,
    color: TONE_COLOR[tone],
    wrong: tone === 'destructive',
  };
}

/** The background of a port's status badge, the colors of the driver portal. */
export const connectorStatusColor = driverStatusBackground;
