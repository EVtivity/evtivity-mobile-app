// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Shapes returned by the /v1/portal/* API. Kept permissive (optional fields)
// because the API uses .passthrough() and individual endpoints return supersets.

import type { PriceDisplay } from '@/lib/price-display';
import type { SessionAccountBilling } from '@/lib/fleet-billing';
import type { DriverAvatar } from './avatar';
import type { OwedLegalDocument } from './legal';

export interface Driver {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  language: string;
  timezone: string;
  // The mode ('light' or 'dark'). The app follows the device's light or dark setting.
  themePreference: string;
  // The theme: 'default', 'soft' or 'high-contrast' (CSMS v0.1.51). Missing on an
  // older API, which reads as Default (parseUiTheme).
  uiTheme?: string;
  distanceUnit: string;
  // Prices including ('gross') or excluding ('net') tax. Null follows the
  // company setting (see usePriceDisplay).
  priceDisplay?: PriceDisplay | null;
  emailVerified: boolean;
  // The corrected address of a driver who has not confirmed one yet. It counts
  // once its link is opened (absent from older servers).
  pendingEmail?: string | null;
  mfaEnabled?: boolean;
  createdAt?: string;
  // GET /v1/portal/auth/me only; the app reads it through useDriverAvatar.
  avatar?: DriverAvatar | null;
  // GET /v1/portal/auth/me only: the legal documents the driver still owes.
  legalOwed?: OwedLegalDocument[];
}

export interface AuthSuccess {
  driver: Driver;
  token: string;
  refreshToken: string;
  expiresIn: number;
}

export interface MfaRequired {
  mfaRequired: true;
  mfaMethod: 'email' | 'sms' | 'totp';
  mfaToken: string;
  challengeId?: number;
  /** Where the code went, masked (absent from older servers). */
  sentTo?: string;
}

export type LoginResult = AuthSuccess | MfaRequired;

export function isMfaRequired(r: LoginResult): r is MfaRequired {
  return (r as MfaRequired).mfaRequired === true;
}

export type ConnectorStatus =
  | 'available'
  | 'occupied'
  | 'reserved'
  | 'unavailable'
  | 'faulted'
  | 'charging'
  | 'preparing'
  | 'suspended_ev'
  | 'suspended_evse'
  | 'finishing'
  | 'idle'
  | 'discharging'
  | 'ev_connected';

/** The prices a running session is charged with now, in the session's currency. */
export interface SessionCurrentPrice {
  pricePerKwh: string | null;
  pricePerMinute: string | null;
  pricePerSession: string | null;
  idleFeePricePerMinute: string | null;
  taxRate: string | null;
  taxBasis: string;
}

export type PausedBy = 'vehicle' | 'charger';

export interface ChargingSession {
  id: string;
  stationId: string;
  stationName?: string;
  // The charging point of the session (null when unknown): site, unit, OCPP
  // EVSE and connector numbers, connector type.
  siteName?: string | null;
  unitName?: string | null;
  evseId?: number | null;
  connectorId?: number | null;
  connectorType?: string | null;
  status: 'active' | 'completed' | 'failed' | 'faulted' | 'pending';
  startedAt: string;
  endedAt?: string | null;
  energyDeliveredWh?: number;
  currentCostCents?: number;
  finalCostCents?: number;
  // ISO 4217 currency the session was billed in. Costs are in this currency.
  currency: string;
  // Tax contained in the cost (final, else running) in cents, as the API
  // stores it with the cost. Above 0 when the cost includes tax.
  taxCents?: number | null;
  /** Free charging (the running session only: the lists do not say it). */
  isFree?: boolean;
  idleStartedAt?: string | null;
  co2AvoidedKg?: number | null;
  // Who paused a running session (absent from older servers, which name only idleStartedAt).
  pausedBy?: PausedBy | null;
  // Absent from the lists of older servers.
  payment?: { status: string; refundedCents?: number } | null;
  // Why it ended (absent from the lists of older servers).
  stoppedReason?: string | null;
  // Set when the session is billed to a fleet (charge on account).
  accountBilling?: SessionAccountBilling | null;
}

// Status of a session's payment record (GET /v1/portal/sessions/:id, payment.status),
// as the API stores it. pending and pre_authorized can still change; the others
// are terminal.
export type PaymentStatus =
  | 'pending'
  | 'pre_authorized'
  | 'captured'
  | 'partially_refunded'
  | 'refunded'
  | 'failed'
  | 'cancelled';

export interface SupportCase {
  id: string;
  caseNumber: string;
  subject: string;
  status: string;
  category: string;
  priority: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupportMessage {
  id: number;
  // assistant: the automatic answer of the driver AI support.
  senderType: 'driver' | 'operator' | 'system' | 'assistant';
  body: string;
  createdAt: string;
}

export interface Vehicle {
  id: string;
  make: string | null;
  model: string | null;
  year: string | null;
  /** Color group (src/lib/vehicle-appearance.ts), null when not set. */
  color?: string | null;
  /** Body type (src/lib/vehicle-appearance.ts), null when not set. */
  bodyType?: string | null;
  /** VIN (17 characters, uppercase). */
  vin?: string | null;
  /** EVCCID or MAC address of the EV charging controller (MAC as 12 hex digits). */
  evccid?: string | null;
  /** Autocharge (charge by plugging in) is on. */
  autochargeEnabled?: boolean;
  /** The operator blocked Autocharge: only the operator can unblock it. */
  autochargeBlocked?: boolean;
  /** The last session a charger sent this vehicle's id for. */
  lastSeen?: { stationId: string; siteName: string | null; at: string } | null;
}

export interface RfidToken {
  id: string;
  idToken: string;
  tokenType: string;
  /** Name the driver or the operator gave the card, null when none. */
  label?: string | null;
  isActive: boolean;
  /** Expiry the operator set, null when the card does not expire. */
  expiresAt?: string | null;
  /** The operator deactivated the card: only the operator can reactivate it. */
  blockedByOperator?: boolean;
  /** A fleet owns the card: only the fleet changes it (403 TOKEN_MANAGED_BY_FLEET). */
  managedByFleet?: boolean;
  /** Name of the fleet that owns the card, null for the driver's own cards and while fleets are off. */
  fleetName?: string | null;
  /** A fleet card while fleet management is off: stations refuse it. */
  refusedAtStations?: boolean;
}

export interface Paginated<T> {
  data: T[];
  total: number;
}
