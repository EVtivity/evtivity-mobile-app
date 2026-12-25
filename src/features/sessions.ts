// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { useEffect, useRef } from 'react';
import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useScreenQuery } from '@/lib/use-screen-query';
import { createSettleTracker, isSessionSettled, sessionListStateKey } from '@/lib/session-refresh';
import type { ChargingSession, PausedBy, SessionCurrentPrice } from '@/lib/types';
import type { SessionAccountBilling } from '@/lib/fleet-billing';
import type { ReservationCharge } from '@/lib/reservation-fee';
import type { VehicleCapture } from '@/lib/vehicle-id';

interface ActiveSession {
  id: string;
  stationId: string | null;
  stationName: string | null;
  transactionId: string | null;
  startedAt: string;
  energyDeliveredWh: number | null;
  currentCostCents: number | null;
  currency: string;
  pausedBy?: PausedBy | null;
}

export interface MonthlySummary {
  totalCostCents: number;
  totalEnergyWh: number;
  totalCo2AvoidedKg: number;
  sessionCount: number;
  currency: string;
  // Sessions and reservation charges, refunds taken off: what the driver pays
  // for the month. Absent from older servers, like the charges.
  totalChargedCents?: number;
  reservationCharges?: ReservationCharge[];
}

interface StopSessionResult {
  status: 'stopping' | 'stopped' | 'ghostRecovered';
  chargingSessionId: string;
}

export function useActiveSessions() {
  return useScreenQuery({
    queryKey: ['sessions', 'active'],
    queryFn: () => api.getData<ActiveSession>('/v1/portal/chargers/sessions/active'),
    refetchInterval: 10_000,
  });
}

export function useRecentSessions(limit = 3) {
  return useScreenQuery({
    queryKey: ['sessions', 'recent', limit],
    queryFn: () => api.getData<ChargingSession>(`/v1/portal/sessions?limit=${String(limit)}`),
    refetchInterval: 30_000,
  });
}

export function useSessionsByMonth(month: string) {
  return useQuery({
    queryKey: ['sessions', 'month', month],
    queryFn: () =>
      api.getData<ChargingSession>(
        `/v1/portal/sessions?month=${encodeURIComponent(month)}&limit=100`,
      ),
    enabled: month.length > 0,
  });
}

// Shared query config for a single month's summary, so the single and the
// parallel hooks use the same key and fetch (and therefore the same cache).
function monthlySummaryQuery(month: string) {
  return {
    queryKey: ['sessions', 'monthly-summary', month],
    queryFn: () =>
      api.get<MonthlySummary>(
        `/v1/portal/sessions/monthly-summary?month=${encodeURIComponent(month)}`,
      ),
    enabled: month.length > 0,
  };
}

export function useMonthlySummary(month: string) {
  return useQuery(monthlySummaryQuery(month));
}

// Fetch several months' summaries in parallel. Shares the per-month cache with
// useMonthlySummary (same query key), so the selected month is not refetched.
export function useMonthlySummaries(months: string[]) {
  return useQueries({ queries: months.map(monthlySummaryQuery) });
}

export interface PowerPoint {
  timestamp: string;
  powerW: number;
}

export interface EnergyPoint {
  timestamp: string;
  energyWh: number;
}

export interface SessionPayment {
  id: number;
  status: string;
  currency: string;
  preAuthAmountCents: number | null;
  capturedAmountCents: number | null;
  refundedAmountCents: number;
  paymentSource: string;
  failureReason: string | null;
}

/** A billed part of a session with its tax, from the API. */
export interface SessionCostLine {
  part: 'energy' | 'time' | 'session' | 'idle' | 'reservation';
  grossCents: number;
}

export type SessionLimit = 'cost' | 'energy' | 'time';

export interface SessionVehicle {
  id: string;
  make: string | null;
  model: string | null;
  year: string | null;
  vin?: string | null;
  evccid?: string | null;
  autochargeEnabled?: boolean;
  efficiencyMiPerKwh: number;
}

// Full GET /v1/portal/sessions/:id shape. Superset of ChargingSession adding the
// payment record, the token/vehicle used, the linked reservation, and live power.
export interface SessionDetail {
  id: string;
  transactionId: string | null;
  status: string;
  startedAt: string;
  endedAt: string | null;
  energyDeliveredWh: number | null;
  co2AvoidedKg: number | null;
  finalCostCents: number | null;
  currentCostCents: number | null;
  currency: string;
  // The cost (finalCostCents, else currentCostCents) always includes tax. The
  // API splits out the tax it contains per tariff, as billed. All three are
  // null when the cost contains no tax or the split is not known yet. taxRate
  // is also null when tariffs with different tax rates applied.
  netCents: number | null;
  taxCents: number | null;
  taxRate: string | null;
  stationName: string | null;
  siteName: string | null;
  unitName?: string | null;
  evseId?: number | null;
  connectorId?: number | null;
  connectorType?: string | null;
  siteAddress: string | null;
  siteCity: string | null;
  siteState: string | null;
  reservationId: string | null;
  stoppedReason: string | null;
  idleStartedAt: string | null;
  // Who paused it (absent from older servers).
  pausedBy?: PausedBy | null;
  // When the idle fee starts or started, null without one (absent from older servers).
  idleFeeStartsAt?: string | null;
  // The limit the charger reported reaching.
  limitReached?: SessionLimit | null;
  // Free charging, as opposed to a session that has cost nothing yet (absent from older servers).
  isFree?: boolean;
  // Null after the session (absent from older servers).
  currentPrice?: SessionCurrentPrice | null;
  updatedAt: string | null;
  currentPowerW: number | null;
  payment: SessionPayment | null;
  // What the cost is made of, tax included: the lines add up to it. Null when
  // only the total is known, absent from older servers.
  costLines?: SessionCostLine[] | null;
  // Set when the session is billed to a fleet (charge on account).
  accountBilling?: SessionAccountBilling | null;
  token: { idToken: string; tokenType: string } | null;
  vehicle: SessionVehicle | null;
  /** The vehicle id the charger sent at the start (Autocharge). */
  vehicleCapture?: VehicleCapture | null;
  /** The session was started by an Autocharge vehicle. */
  autocharge?: boolean;
  /** Autocharge is on at the session's site. */
  autochargeAvailable?: boolean;
}

const settleTracker = createSettleTracker();

// Polls while the session charges, then until its payment settles (bounded by
// SETTLE_POLL_CAP_MS), so a pre-authorized payment turns captured on screen.
// An unsettled session is never served from cache on mount. When the polled
// status, payment or fleet billing state changes, the session lists (Activity,
// recent, active) refetch so their rows match the detail.
export function useSession(id: string) {
  const qc = useQueryClient();
  const query = useScreenQuery({
    queryKey: ['session', id],
    queryFn: () => api.get<SessionDetail>(`/v1/portal/sessions/${id}`),
    enabled: id.length > 0,
    staleTime: (q) => (q.state.data != null && isSessionSettled(q.state.data) ? 60_000 : 0),
    refetchInterval: (q) => settleTracker.refetchInterval(id, q.state.data, Date.now()),
  });

  const stateKey = query.data != null ? sessionListStateKey(query.data) : null;
  const lastStateKey = useRef<string | null>(null);
  useEffect(() => {
    if (stateKey == null) return;
    const previous = lastStateKey.current;
    lastStateKey.current = stateKey;
    if (previous != null && previous !== stateKey) {
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    }
  }, [qc, stateKey]);

  return query;
}

// Assigns (or clears, with null) the vehicle used to estimate mileage on a
// session. The session's efficiency comes from the chosen vehicle.
export function useSetSessionVehicle(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vehicleId: string | null) =>
      api.patch(`/v1/portal/sessions/${encodeURIComponent(id)}/vehicle`, { vehicleId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['session', id] });
    },
  });
}

/**
 * "Use This Vehicle for Plug-In Charging": the vehicle id the charger sent for
 * this session goes on an existing vehicle or a new one, with Autocharge on by
 * default.
 */
export type SessionVehicleClaim = (
  { vehicleId: string } | { vehicle: { make: string; model: string } }
) & { enableAutocharge: boolean };

export function useClaimSessionVehicle(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SessionVehicleClaim) =>
      api.post<{ vehicleId: string; created: boolean; autochargeEnabled: boolean }>(
        `/v1/portal/sessions/${encodeURIComponent(id)}/vehicle-claim`,
        input,
      ),
    // On error too: VEHICLE_ID_IN_USE or VEHICLE_BLOCKED_BY_OPERATOR mean the
    // vehicles on screen are stale.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['session', id] });
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
    },
  });
}

export interface MonthlyStatement {
  month: string;
  driverName: string;
  sessions: {
    id: string;
    startedAt: string | null;
    endedAt: string | null;
    energyDeliveredWh: number | null;
    co2AvoidedKg: number | null;
    finalCostCents: number | null;
    currency: string;
    // Tax contained in finalCostCents in cents, as stored. Above 0 when the
    // cost includes tax.
    taxCents: number | null;
    siteName: string | null;
    siteCity: string | null;
    payment?: { status: string; refundedCents: number } | null;
    // Set when the session is billed to a fleet. One the fleet pays is not in the total.
    accountBilling?: SessionAccountBilling | null;
  }[];
  totals: {
    totalCostCents: number;
    currency: string;
    totalEnergyWh: number;
    totalCo2AvoidedKg: number;
    sessionCount: number;
    // The reservation charges, and both together (absent from older servers).
    reservationFeeCents?: number;
    totalChargedCents?: number;
    // What was refunded of the sessions, taken off totalChargedCents.
    refundedCents?: number;
    // Sessions billed in an earlier currency, left out of the total.
    otherCurrencySessionCount?: number;
  };
  reservationCharges?: ReservationCharge[];
}

export function useMonthlyStatement(month: string) {
  return useQuery({
    queryKey: ['sessions', 'monthly-statement', month],
    queryFn: () =>
      api.get<MonthlyStatement>(
        `/v1/portal/sessions/monthly-statement?month=${encodeURIComponent(month)}`,
      ),
    enabled: month.length > 0,
  });
}

// Per-session time series for the live charging charts, mirroring the portal.
// Both poll every 10s while the session is active; the API prepends a synthetic
// 0-point at startedAt so a chart renders from the first real reading.
export function useSessionPowerHistory(id: string, active: boolean) {
  return useScreenQuery({
    queryKey: ['session', id, 'power-history'],
    queryFn: () => api.getData<PowerPoint>(`/v1/portal/sessions/${id}/power-history`),
    enabled: id.length > 0,
    refetchInterval: active ? 10_000 : false,
  });
}

export function useSessionEnergyHistory(id: string, active: boolean) {
  return useScreenQuery({
    queryKey: ['session', id, 'energy-history'],
    queryFn: () => api.getData<EnergyPoint>(`/v1/portal/sessions/${id}/energy-history`),
    enabled: id.length > 0,
    refetchInterval: active ? 10_000 : false,
  });
}

/** Longer than the 35 s the server waits for the charger, so a refusal is said first. */
export const STOP_SAFETY_TIMEOUT_MS = 50_000;

export function useStopSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) =>
      api.post<StopSessionResult>(`/v1/portal/chargers/sessions/${sessionId}/stop`),
    onSuccess: (_data, sessionId) => {
      void qc.invalidateQueries({ queryKey: ['session', sessionId] });
      void qc.invalidateQueries({ queryKey: ['sessions', 'active'] });
    },
  });
}
