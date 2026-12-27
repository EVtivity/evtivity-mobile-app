// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// GENERATED from @evtivity/lib/charger-status (the CSMS repo). Do not edit by hand;
// regenerate it from the CSMS repo.

import type { LanguageCode as UiLanguage } from '@/lib/config';

// The definitions of the charger status module: every connector status the CSMS stores, what it
// means and how OCPP and OCPI name it. Everything else in this folder is built from this table.

/** What a connector does, the one property every rule is made of. */
export type ConnectorPhase =
  /** Nothing plugged in, a car can charge. */
  | 'free'
  /** A car is plugged in, no energy flows and no session says it is paused. */
  | 'cable'
  /** Energy flows. */
  | 'energy'
  /** A running session is paused. */
  | 'paused'
  /** Held for a reservation. */
  | 'held'
  /** Out of service, by a fault or by choice. */
  | 'down';

interface StatusDefinition {
  phase: ConnectorPhase;
  /** The OCPP value it is stored for. */
  ocpp: string;
  /** Where that value comes from: `StatusNotification` of 1.6 or 2.x, or `chargingState` of a 2.x TransactionEvent. */
  from: readonly ('1.6' | '2.x' | 'chargingState')[];
  /** The EVSE status roaming partners get (OCPI 8.4.26). */
  ocpi: 'AVAILABLE' | 'BLOCKED' | 'CHARGING' | 'INOPERATIVE' | 'OUTOFORDER' | 'RESERVED';
}

/** `connectors.status`, in the order of the database enum. */
export const CONNECTOR_STATUS_DEFINITIONS = {
  available: { phase: 'free', ocpp: 'Available', from: ['1.6', '2.x'], ocpi: 'AVAILABLE' },
  // OCPP 2.x says no more than this about a plugged in car; chargingState refines it.
  occupied: { phase: 'cable', ocpp: 'Occupied', from: ['2.x'], ocpi: 'CHARGING' },
  reserved: { phase: 'held', ocpp: 'Reserved', from: ['1.6', '2.x'], ocpi: 'RESERVED' },
  unavailable: { phase: 'down', ocpp: 'Unavailable', from: ['1.6', '2.x'], ocpi: 'INOPERATIVE' },
  faulted: { phase: 'down', ocpp: 'Faulted', from: ['1.6', '2.x'], ocpi: 'OUTOFORDER' },
  charging: {
    phase: 'energy',
    ocpp: 'Charging',
    from: ['1.6', 'chargingState'],
    ocpi: 'CHARGING',
  },
  // Before a transaction. A plugged in car holds the EVSE for OCPI, whether or not energy flows.
  preparing: { phase: 'cable', ocpp: 'Preparing', from: ['1.6'], ocpi: 'CHARGING' },
  suspended_ev: {
    phase: 'paused',
    ocpp: 'SuspendedEV',
    from: ['1.6', 'chargingState'],
    ocpi: 'CHARGING',
  },
  suspended_evse: {
    phase: 'paused',
    ocpp: 'SuspendedEVSE',
    from: ['1.6', 'chargingState'],
    ocpi: 'CHARGING',
  },
  // After a transaction, the car is still plugged in: the EVSE is of no use until it leaves
  // (OCPI BLOCKED: "not accessible because of a physical barrier, i.e. a car").
  finishing: { phase: 'cable', ocpp: 'Finishing', from: ['1.6'], ocpi: 'BLOCKED' },
  idle: { phase: 'paused', ocpp: 'Idle', from: ['chargingState'], ocpi: 'CHARGING' },
  discharging: {
    phase: 'energy',
    ocpp: 'Discharging',
    from: ['chargingState'],
    ocpi: 'CHARGING',
  },
  ev_connected: {
    phase: 'cable',
    ocpp: 'EVConnected',
    from: ['chargingState'],
    ocpi: 'CHARGING',
  },
} as const satisfies Record<string, StatusDefinition>;

export type ConnectorStatus = keyof typeof CONNECTOR_STATUS_DEFINITIONS;

export const CONNECTOR_STATUSES = Object.keys(CONNECTOR_STATUS_DEFINITIONS) as [
  ConnectorStatus,
  ...ConnectorStatus[],
];

function inPhase(...phases: ConnectorPhase[]): readonly ConnectorStatus[] {
  return CONNECTOR_STATUSES.filter((s) => phases.includes(CONNECTOR_STATUS_DEFINITIONS[s].phase));
}

function without(
  group: readonly ConnectorStatus[],
  ...left: ConnectorStatus[]
): readonly ConnectorStatus[] {
  return group.filter((s) => !left.includes(s));
}

/** Energy flows. */
export const ENERGY_STATUSES = inPhase('energy');
/** A running session is paused, by the car, the charger or a limit. */
export const PAUSED_STATUSES = inPhase('paused');
/** The station or the car stopped the energy of a running session, and says so. */
export const SUSPENDED_STATUSES = without(inPhase('paused'), 'idle');
/** A session runs at the connector: it is in use, not broken. */
export const IN_SESSION_STATUSES = inPhase('energy', 'paused');
/** A car is plugged in, before or after a session. */
export const CABLE_ONLY_STATUSES = inPhase('cable');
/** A car is plugged in, whatever it does. */
export const PLUGGED_IN_STATUSES = inPhase('cable', 'energy', 'paused');
/** Out of service. They say nothing about a cable: the connector keeps the cable it had. */
export const DOWN_STATUSES = inPhase('down');
/**
 * A remote start works. `finishing` (1.6) counts: a real station takes a new start while the cable
 * is still in, as with 2.x `occupied`.
 */
export const STARTABLE_STATUSES = inPhase('free', 'cable');
/** An operator cannot delete or retire the connector now. After a session it is free to go. */
export const REMOVAL_BLOCKING_STATUSES = without(PLUGGED_IN_STATUSES, 'finishing');
/**
 * A transaction may still run at the station: `preparing` has none yet, `finishing` none any more.
 * The stale session cleanup leaves such a session alone, and a stuck one gets a stop suggested.
 */
export const IN_TRANSACTION_STATUSES = without(PLUGGED_IN_STATUSES, 'preparing', 'finishing');
/**
 * OCPP 1.6 after a boot: a transaction runs on the connector. 2.x `occupied` says nothing about
 * it (its TransactionEvents decide), and the other statuses do not come from a 1.6 station.
 */
export const BOOT_TRANSACTION_RUNNING_STATUSES = IN_SESSION_STATUSES.filter((s) =>
  (CONNECTOR_STATUS_DEFINITIONS[s].from as readonly string[]).includes('1.6'),
);
/**
 * The station explains why no energy flows, and it is not the car: the meter alone then starts no
 * idle time (and no idle fee).
 */
export const NOT_IDLE_BY_CAR_STATUSES: readonly ConnectorStatus[] = [
  'faulted',
  'suspended_evse',
  'finishing',
  'idle',
  'ev_connected',
];

/** Whether a status belongs to a group; an unknown or missing one never does. */
export function isStatusIn(
  group: readonly ConnectorStatus[],
  status: string | null | undefined,
): boolean {
  return status != null && (group as readonly string[]).includes(status);
}

const BY_OCPP_NAME = new Map<string, ConnectorStatus>(
  CONNECTOR_STATUSES.map((s) => [CONNECTOR_STATUS_DEFINITIONS[s].ocpp, s]),
);

/** The status stored for a connector status a station sends; a value OCPP does not know is no available connector. */
export function statusOfOcpp(value: string): ConnectorStatus {
  return BY_OCPP_NAME.get(value) ?? 'unavailable';
}

/** The status stored for the `chargingState` of a 2.x TransactionEvent; undefined when it has none. */
export function statusOfChargingState(value: string): ConnectorStatus | undefined {
  const status = BY_OCPP_NAME.get(value);
  if (status == null) return undefined;
  const from: readonly string[] = CONNECTOR_STATUS_DEFINITIONS[status].from;
  return from.includes('chargingState') ? status : undefined;
}

const BY_ANY_SPELLING = new Map<string, ConnectorStatus>(
  CONNECTOR_STATUSES.map((s) => [s.replaceAll('_', ''), s]),
);

/** A status in the stored or the OCPP spelling (`suspended_ev`, `SuspendedEV`); null for no status. */
export function parseConnectorStatus(value: string | null | undefined): ConnectorStatus | null {
  return BY_ANY_SPELLING.get((value ?? '').toLowerCase().replaceAll('_', '')) ?? null;
}

// The rules of the charger status module: one status out of several connectors, and what a station
// allows. The database form of each rule that needs one is in `sql.ts`.

// ---- What a driver sees ----

// The strongest first: a connector in use wins (of one EVSE only one is used at a time), then a
// reservation, then an available one. Faulted or unavailable shows only when none can serve.
const DRIVER_ORDER: readonly ConnectorStatus[] = [
  'charging',
  'discharging',
  'suspended_ev',
  'suspended_evse',
  'idle',
  'occupied',
  'ev_connected',
  'preparing',
  'finishing',
  'reserved',
  'available',
  'faulted',
  'unavailable',
];

/** The status a driver sees for one EVSE, from all of its connectors. */
export function evseDisplayStatus(statuses: readonly (string | null | undefined)[]): string {
  const known = statuses.filter((s): s is string => s != null);
  return DRIVER_ORDER.find((s) => known.includes(s)) ?? known[0] ?? 'unavailable';
}

/** A driver can start at a connector with this status. */
export function isStartable(status: string | null | undefined): boolean {
  return isStatusIn(STARTABLE_STATUSES, status);
}

/**
 * The status a port shows: one that reports Available but cannot be used (the station is offline,
 * disabled or under maintenance, or the EVSE reserved) shows Unavailable.
 */
export function portDisplayStatus(status: string, usable: boolean): string {
  return !usable && status === 'available' ? 'unavailable' : status;
}

// ---- What an operator sees ----

/** Every status a station, one of its units or an EVSE can show in the CSMS. */
export const STATION_STATUSES = [
  'charging',
  'ev_connected',
  'reserved',
  'faulted',
  'available',
  'unavailable',
  'unknown',
] as const;
export type StationStatus = (typeof STATION_STATUSES)[number];

/**
 * The status of a whole station, one of its units or an EVSE, from its connector statuses, for the
 * operator: `charging` only while a connector charges or a
 * session runs at a connector with a car on it (a session whose end never came does not hide a
 * fault), `ev_connected` while a car is only plugged in, then reserved, faulted, unknown (no
 * connector), available (a car can charge at one of them, owner decision 2026-12-26) and
 * unavailable (none is free). The database form is `stationStatusSql`.
 *
 * Leave `sessionRunning` out when it is not known: a paused connector then counts as a running
 * session.
 */
export function connectorSummaryStatus(
  statuses: readonly string[],
  sessionRunning?: boolean,
): StationStatus {
  const any = (group: readonly ConnectorStatus[]): boolean =>
    statuses.some((s) => isStatusIn(group, s));
  if (any(ENERGY_STATUSES)) return 'charging';
  if (any(PAUSED_STATUSES)) return sessionRunning === false ? 'ev_connected' : 'charging';
  if (any(CABLE_ONLY_STATUSES)) return sessionRunning === true ? 'charging' : 'ev_connected';
  if (statuses.includes('reserved')) return 'reserved';
  if (statuses.includes('faulted')) return 'faulted';
  if (statuses.length === 0) return 'unknown';
  if (statuses.includes('available')) return 'available';
  return 'unavailable';
}

// ---- The station as a whole ----

export interface StationLevelState {
  disabledReason: string | null;
  firmwareState: string | null;
  reportedStatus: string | null;
}

/**
 * The whole station cannot charge: disabled, installing or failed firmware, or it reports itself
 * unavailable or faulted. A faulted connector is not included: it only blocks that connector. The
 * database form is `stationLevelUnavailableSql`.
 */
export function isStationLevelUnavailable(state: StationLevelState): boolean {
  return (
    state.disabledReason != null ||
    state.firmwareState != null ||
    state.reportedStatus === 'unavailable' ||
    state.reportedStatus === 'faulted'
  );
}

/** Why a station is not available (`stationStatusReasonSql`). */
export type StationStatusReason =
  | 'operator_disabled'
  | 'security_disabled'
  | 'firmware_failed'
  | 'station_faulted'
  | 'connector_faulted'
  | 'firmware_installing'
  | 'station_unavailable';

// ---- What a roaming partner sees ----

const OCPI_ORDER = [
  'OUTOFORDER',
  'CHARGING',
  'BLOCKED',
  'RESERVED',
  'INOPERATIVE',
  'AVAILABLE',
] as const;

/** The OCPI status of an EVSE from its connectors, before its station and maintenance count. */
export function ocpiEvseStatus(
  statuses: readonly string[],
): (typeof OCPI_ORDER)[number] | 'UNKNOWN' {
  const known = statuses.map((s) =>
    s in CONNECTOR_STATUS_DEFINITIONS
      ? CONNECTOR_STATUS_DEFINITIONS[s as ConnectorStatus].ocpi
      : null,
  );
  return OCPI_ORDER.find((s) => known.includes(s)) ?? 'UNKNOWN';
}

// ---- What a bus depot system sees (VDV 463) ----

/** The VDV 463 status of a stored connector status. */
export function vdvConnectorStatus(
  status: string,
): 'Available' | 'Reserved' | 'Unavailable' | 'Faulted' | 'Occupied' {
  switch (status) {
    case 'available':
      return 'Available';
    case 'reserved':
      return 'Reserved';
    case 'unavailable':
      return 'Unavailable';
    case 'faulted':
      return 'Faulted';
    default:
      return 'Occupied';
  }
}

const VDV_PROCESS_STATES = {
  charging: 'Charging',
  suspended_ev: 'SuspendedEV',
  suspended_evse: 'SuspendedEVSE',
  finishing: 'Finishing',
  preparing: 'Preparing',
  ev_connected: 'Preparing',
  occupied: 'Preparing',
} as const satisfies Partial<Record<ConnectorStatus, string>>;

export type VdvProcessState = (typeof VDV_PROCESS_STATES)[keyof typeof VDV_PROCESS_STATES];

/** The VDV 463 state of a charging process, from the connectors of its EVSE. */
export function vdvProcessState(statuses: readonly string[]): VdvProcessState {
  const known: Partial<Record<string, VdvProcessState>> = VDV_PROCESS_STATES;
  return statuses.map((s) => known[s]).find((s) => s != null) ?? 'Preparing';
}

// ---- What the site layout shows ----

/** Station states of the site layout, most severe first. */
export const STATION_DISPLAY_STATES = [
  'faulted',
  'maintenance',
  'unavailable',
  'offline',
  'reserved',
  'charging',
  'ev_connected',
  'available',
  'online',
] as const;
export type StationDisplayState = (typeof STATION_DISPLAY_STATES)[number];

export interface DisplayStateInput {
  /** The station status (`connectorSummaryStatus`, with its station-level states). */
  status: string | null;
  isOnline: boolean;
  inMaintenance?: boolean | undefined;
  evses: ReadonlyArray<{ connectors: ReadonlyArray<{ status: string }> }>;
}

/**
 * The one state a station shows on the site layout (2D cards, 3D view, popup): faulted (the
 * station or any connector) > maintenance > unavailable > offline > reserved (the station or any
 * connector) > charging > ev_connected > available > online (an online station whose status is
 * unknown, such as one without connectors).
 *
 * Maintenance comes before unavailable and offline: a maintenance window sets its stations
 * Inoperative, so they report Unavailable, and a technician may power one off. Both are the
 * expected effect of the window. A fault still wins: the window does not explain it.
 */
export function stationDisplayState(station: DisplayStateInput): StationDisplayState {
  const connectorStatuses = station.evses.flatMap((e) => e.connectors.map((c) => c.status));
  if (station.status === 'faulted' || connectorStatuses.includes('faulted')) return 'faulted';
  if (station.inMaintenance === true) return 'maintenance';
  if (station.status === 'unavailable') return 'unavailable';
  if (!station.isOnline) return 'offline';
  if (station.status === 'reserved' || connectorStatuses.includes('reserved')) return 'reserved';
  if (station.status === 'charging') return 'charging';
  if (station.status === 'ev_connected') return 'ev_connected';
  if (station.status === 'available') return 'available';
  return 'online';
}

/**
 * The state one EVSE of a station shows on its 2D card, with the same markers as the station:
 * faulted > unavailable > reserved > charging > ev_connected > available > online (status unknown).
 */
export function evseDisplayState(evse: {
  connectors: ReadonlyArray<{
    status: string;
    isPluggedIn?: boolean | undefined;
    /** Set only while a session runs on the connector. */
    energyDeliveredWh?: number | null | undefined;
  }>;
}): StationDisplayState {
  const statuses = evse.connectors.map((c) => c.status.toLowerCase());
  if (statuses.includes('faulted')) return 'faulted';
  if (statuses.length > 0 && statuses.every((s) => s === 'unavailable')) return 'unavailable';
  if (statuses.includes('reserved')) return 'reserved';
  const known = evse.connectors.some((c) => c.energyDeliveredWh !== undefined);
  const summary = connectorSummaryStatus(
    statuses,
    known ? evse.connectors.some((c) => c.energyDeliveredWh != null) : undefined,
  );
  if (summary === 'charging') return 'charging';
  if (summary === 'ev_connected' || evse.connectors.some((c) => c.isPluggedIn === true)) {
    return 'ev_connected';
  }
  if (statuses.includes('available')) return 'available';
  return 'online';
}

// The displays of the charger status module: the color, badge and icon of every status, in the CSMS
// and for drivers, and those of the site layout. The words are in `labels.ts`.

type Tone = 'blue' | 'green' | 'cyan' | 'orange' | 'yellow' | 'violet' | 'red' | 'slate';

/** Connector status icon names of the design spec mapping (section 12). */
export type ConnectorIconName =
  | 'check'
  | 'zap'
  | 'plug'
  | 'clock'
  | 'pause'
  | 'alert'
  | 'x'
  | 'none';

/**
 * CSMS: blue is ready, green works, cyan has a car plugged in, yellow is paused, orange held,
 * violet done, red a fault, slate turned off. For a driver green is a port to use, blue one in
 * use, and red one that does not work, whatever the reason.
 */
const DISPLAY: Record<ConnectorStatus, { csms: Tone; driver: Tone; icon: ConnectorIconName }> = {
  available: { csms: 'blue', driver: 'green', icon: 'check' },
  occupied: { csms: 'blue', driver: 'blue', icon: 'zap' },
  reserved: { csms: 'orange', driver: 'orange', icon: 'clock' },
  unavailable: { csms: 'slate', driver: 'red', icon: 'x' },
  faulted: { csms: 'red', driver: 'red', icon: 'alert' },
  charging: { csms: 'green', driver: 'blue', icon: 'zap' },
  preparing: { csms: 'cyan', driver: 'cyan', icon: 'plug' },
  suspended_ev: { csms: 'yellow', driver: 'yellow', icon: 'pause' },
  suspended_evse: { csms: 'yellow', driver: 'yellow', icon: 'pause' },
  finishing: { csms: 'violet', driver: 'violet', icon: 'none' },
  idle: { csms: 'yellow', driver: 'yellow', icon: 'pause' },
  discharging: { csms: 'green', driver: 'blue', icon: 'zap' },
  ev_connected: { csms: 'cyan', driver: 'cyan', icon: 'plug' },
};

export type StatusBadgeVariant =
  | 'default'
  | 'secondary'
  | 'destructive'
  | 'outline'
  | 'success'
  | 'warning'
  | 'info';

interface ToneStyle {
  /** Marks and chart slices. */
  color: string;
  /**
   * Small line icons on a white card: at least 3:1 (WCAG 2.2 SC 1.4.11), so the 600 shade where
   * the 500 shade falls below it.
   */
  iconOnLight: string;
  /** Tailwind classes; both apps scan this folder (`@source` in their index.css). */
  badge: string;
  /** The variant of the CSMS Badge in this color. Orange and violet have none: they take `badge`. */
  variant: StatusBadgeVariant;
  variantNeedsBadge?: true;
}

const TONES: Record<Tone, ToneStyle> = {
  blue: {
    color: '#3b82f6',
    iconOnLight: '#3b82f6',
    badge: 'bg-blue-500 text-blue-50 hover:bg-blue-500/80',
    variant: 'default',
  },
  green: {
    color: '#22c55e',
    iconOnLight: '#16a34a',
    badge: 'bg-green-500 text-green-950 hover:bg-green-500/80',
    variant: 'success',
  },
  cyan: {
    color: '#06b6d4',
    iconOnLight: '#0891b2',
    badge: 'bg-cyan-500 text-cyan-950 hover:bg-cyan-500/80',
    variant: 'info',
  },
  orange: {
    color: '#f97316',
    iconOnLight: '#ea580c',
    badge: 'bg-orange-500 text-orange-950 hover:bg-orange-500/80',
    variant: 'outline',
    variantNeedsBadge: true,
  },
  yellow: {
    color: '#f59e0b',
    iconOnLight: '#d97706',
    badge: 'bg-yellow-500 text-yellow-950 hover:bg-yellow-500/80',
    variant: 'warning',
  },
  violet: {
    color: '#8b5cf6',
    iconOnLight: '#8b5cf6',
    badge: 'bg-violet-500 text-violet-50 hover:bg-violet-500/80',
    variant: 'default',
    variantNeedsBadge: true,
  },
  red: {
    color: '#ef4444',
    iconOnLight: '#ef4444',
    badge: 'bg-red-500 text-red-50 hover:bg-red-500/80',
    variant: 'destructive',
  },
  slate: {
    color: '#64748b',
    iconOnLight: '#64748b',
    badge: 'bg-slate-500 text-slate-50 hover:bg-slate-500/80',
    variant: 'secondary',
  },
};

function toneOf(status: string, audience: 'csms' | 'driver'): ToneStyle | undefined {
  return status in DISPLAY ? TONES[DISPLAY[status as ConnectorStatus][audience]] : undefined;
}

/** The language key of a status word, the same in the CSMS and the driver portal. */
export function statusLabelKey<S extends string>(status: S): `status.${S}` {
  return `status.${status}`;
}

// ---- CSMS ----

function colors(pick: (tone: ToneStyle) => string): Record<ConnectorStatus, string> {
  return Object.fromEntries(
    CONNECTOR_STATUSES.map((s) => [s, pick(TONES[DISPLAY[s].csms])]),
  ) as Record<ConnectorStatus, string>;
}

/** The color of each status; `removed` marks a payment terminal taken off its station. */
export const STATUS_COLORS: Record<ConnectorStatus | 'removed', string> = {
  ...colors((tone) => tone.color),
  removed: '#9ca3af',
};

/**
 * Status colors of a chart slice. A slice has no icon beside it, so faulted is the only red and
 * unavailable gets a color of its own.
 */
export const STATUS_SLICE_COLORS: Record<string, string> = {
  ...STATUS_COLORS,
  unavailable: '#475569',
};

/** Status colors of small line icons on a card, per theme (`iconOnLight`). */
export const STATUS_ICON_COLORS: Record<'light' | 'dark', Record<string, string>> = {
  light: { ...colors((tone) => tone.iconOnLight), removed: '#6b7280' },
  dark: { ...STATUS_COLORS },
};

/** The icon color of a connector status in a theme (an unknown status shows as a fault). */
export function statusIconColor(status: string, dark: boolean): string {
  return STATUS_ICON_COLORS[dark ? 'dark' : 'light'][status] ?? STATUS_COLORS.faulted;
}

/** The color of a connector status, muted for an unknown one. */
export function connectorStatusColor(status: string): string {
  return toneOf(status, 'csms')?.color ?? 'hsl(var(--muted-foreground))';
}

export function connectorIconName(status: string): ConnectorIconName {
  return status in DISPLAY ? DISPLAY[status as ConnectorStatus].icon : 'none';
}

/** The badge variant of a station status. */
export function stationStatusVariant(status: string): StatusBadgeVariant {
  return toneOf(status, 'csms')?.variant ?? 'outline';
}

/** The classes a station status badge adds to its variant, for a color no variant has. */
export function stationStatusClassName(status: string): string | undefined {
  const tone = toneOf(status, 'csms');
  return tone?.variantNeedsBadge === true ? tone.badge : undefined;
}

/** The badge variant of a connector status: its color comes from the classes, but for an idle car. */
export function connectorStatusVariant(
  status: string,
  isIdling?: boolean,
): 'secondary' | 'warning' {
  return status === 'occupied' && isIdling === true ? 'warning' : 'secondary';
}

/** The color of a connector status badge; none for an idle occupied connector (the warning variant). */
export function connectorStatusClassName(status: string, isIdling?: boolean): string | undefined {
  if (status === 'occupied' && isIdling === true) return undefined;
  return (toneOf(status, 'csms') ?? TONES.red).badge;
}

// ---- Drivers ----

/** The color of a port's status badge for a driver; an unknown status shows as one that does not work. */
export function driverStatusClassName(status: string): string {
  return (toneOf(status, 'driver') ?? TONES.red).badge;
}

/** Only the background of `driverStatusClassName`, for the mobile app: it sets the text color itself. */
export function driverStatusBackground(status: string): string {
  return driverStatusClassName(status).split(' ')[0] ?? '';
}

// ---- Site layout ----

/** The language key of a station state of the site layout. */
export function stationStateLabelKey(
  state: StationDisplayState,
): `sites.layoutState.${StationDisplayState}` {
  return `sites.layoutState.${state}`;
}

/**
 * The color of a station state: that of its status, and theme tokens (as CSS colors) for the
 * states no connector has. Unavailable is red as a fault, with its own icon: offline is the gray
 * one on the layout.
 */
const STATION_STATE_COLORS: Record<StationDisplayState, string> = {
  faulted: STATUS_COLORS.faulted,
  unavailable: STATUS_COLORS.faulted,
  maintenance: 'hsl(var(--warning))',
  offline: 'hsl(var(--muted-foreground))',
  reserved: STATUS_COLORS.reserved,
  charging: STATUS_COLORS.charging,
  ev_connected: STATUS_COLORS.ev_connected,
  available: STATUS_COLORS.available,
  online: 'hsl(var(--success))',
};

export function stationStateColor(state: StationDisplayState): string {
  return STATION_STATE_COLORS[state];
}

/** Percent of the state color in the state text color; the rest is the card foreground. */
export const STATION_STATE_TEXT_MIX = 60;

/**
 * The state color as text on a card (the 3D layout labels): the state color mixed with the card
 * foreground, so it keeps its hue and reads at least 4.5:1 on the card in both themes
 * (`station-state-text-contrast.test.ts`).
 */
export function stationStateTextColor(state: StationDisplayState): string {
  return `color-mix(in srgb, ${stationStateColor(state)} ${String(STATION_STATE_TEXT_MIX)}%, hsl(var(--card-foreground)))`;
}

// The words of the charger status module, in every UI language: OCPP terms for operators in the
// CSMS, plain words for drivers in the portal and the mobile app. The apps read them through
// `t(statusLabelKey(status))`; `withStatusLabels` puts them into the texts of a language.

export const DRIVER_STATUS_LABELS: Record<UiLanguage, Record<ConnectorStatus, string>> = {
  en: {
    available: 'Available',
    occupied: 'Plugged In',
    reserved: 'Reserved',
    unavailable: 'Unavailable',
    faulted: 'Faulted',
    charging: 'Charging',
    preparing: 'Preparing',
    suspended_ev: 'Paused by the Car',
    suspended_evse: 'Paused by the Charger',
    finishing: 'Unplug to Finish',
    idle: 'Idle',
    discharging: 'Discharging',
    ev_connected: 'Plugged In',
  },
  de: {
    available: 'Verfügbar',
    occupied: 'Eingesteckt',
    reserved: 'Reserviert',
    unavailable: 'Nicht verfügbar',
    faulted: 'Störung',
    charging: 'Lädt',
    preparing: 'Wird vorbereitet',
    suspended_ev: 'Vom Auto pausiert',
    suspended_evse: 'Von der Ladestation pausiert',
    finishing: 'Zum Beenden ausstecken',
    idle: 'Leerlauf',
    discharging: 'Entlädt',
    ev_connected: 'Eingesteckt',
  },
  es: {
    available: 'Disponible',
    occupied: 'Conectado',
    reserved: 'Reservado',
    unavailable: 'No disponible',
    faulted: 'Con falla',
    charging: 'Cargando',
    preparing: 'Preparando',
    suspended_ev: 'En pausa por el vehículo',
    suspended_evse: 'En pausa por el cargador',
    finishing: 'Desconecte para terminar',
    idle: 'Inactivo',
    discharging: 'Descargando',
    ev_connected: 'Conectado',
  },
  zh: {
    available: '可用',
    occupied: '已插入',
    reserved: '已预约',
    unavailable: '不可用',
    faulted: '故障',
    charging: '充电中',
    preparing: '准备中',
    suspended_ev: '车辆已暂停',
    suspended_evse: '充电桩已暂停',
    finishing: '拔出电缆以结束',
    idle: '空闲',
    discharging: '放电中',
    ev_connected: '已插入',
  },
  'zh-TW': {
    available: '可用',
    occupied: '已插入',
    reserved: '已預約',
    unavailable: '不可用',
    faulted: '故障',
    charging: '充電中',
    preparing: '準備中',
    suspended_ev: '車輛已暫停',
    suspended_evse: '充電樁已暫停',
    finishing: '拔出纜線以結束',
    idle: '閒置',
    discharging: '放電中',
    ev_connected: '已插入',
  },
};

/** The texts of one language with the status words added under `status`. */
export function withStatusLabels<T extends { status: object }, L extends object>(
  texts: T,
  labels: L,
): T & { status: L } {
  return { ...texts, status: { ...texts.status, ...labels } };
}
