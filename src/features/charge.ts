// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { useScreenQuery } from '@/lib/use-screen-query';
import type { ConnectorStatus } from '@/lib/types';
import { isLostAnswer, lookUp } from '@/lib/lost-answer';
import type { DriverBilling } from '@/lib/fleet-billing';
import type { StationUnit } from '@/lib/station-units';
import type { TariffRestrictions } from '@/lib/restrictions';

export interface ConnectorSummary {
  connectorType: string;
  maxPowerKw: number | null;
  maxCurrentAmps: number | null;
  status: ConnectorStatus;
}

// A station with units (charger boxes) returns one search or nearby row per
// unit, plus one row (unitId null) for its EVSEs without a unit; evseCount,
// availableCount and connectors are that row's. A station without units
// returns one row with both null. Rows can share a stationId, so lists key them
// with chargerKey (@/lib/station-units).
interface ChargerRowUnit {
  unitId?: string | null;
  unitName?: string | null;
}

/** The prices of now of a charger in a list, for this driver. */
export interface ListPricing {
  currency: string;
  taxBasis: string;
  isFree: boolean;
  /** One entry, or one each for AC and DC where they differ. Empty at free vend. */
  prices: (PriceParts & { chargingKind: 'ac' | 'dc' | null })[];
}

export interface NearbyStation extends ChargerRowUnit {
  stationId: string;
  model: string | null;
  isOnline: boolean;
  siteName: string | null;
  siteAddress: string | null;
  siteCity: string | null;
  distanceKm: number;
  evseCount: number;
  availableCount: number;
  connectors: ConnectorSummary[];
  /** Null when no price is set, absent from older servers. */
  pricing?: ListPricing | null;
}

export interface SearchStation extends ChargerRowUnit {
  stationId: string;
  model: string | null;
  isOnline: boolean;
  siteName: string | null;
  siteAddress: string | null;
  siteCity: string | null;
  evseCount: number;
  availableCount: number;
  connectors: ConnectorSummary[];
  /** Null when no price is set, absent from older servers. */
  pricing?: ListPricing | null;
}

export interface StationConnector {
  connectorId: number;
  connectorType: string | null;
  maxPowerKw: number | null;
  maxCurrentAmps: number | null;
  status: ConnectorStatus;
}

export interface StationEvse {
  evseId: number;
  // The unit (charger box) of this EVSE on a station with units; null for an
  // EVSE without a unit and on a station without units.
  unitId?: string | null;
  connectors: StationConnector[];
  reservationExpiresAt: string | null;
  // An active reservation holds this EVSE.
  reserved: boolean;
  // The signed-in driver holds that reservation.
  reservedByMe: boolean;
}

export interface StationDetail {
  stationId: string;
  siteId: string | null;
  model: string | null;
  isOnline: boolean;
  isSimulator: boolean;
  siteName: string | null;
  siteAddress: string | null;
  siteCity: string | null;
  siteState: string | null;
  siteContactName?: string | null;
  siteContactEmail?: string | null;
  siteContactPhone?: string | null;
  paymentEnabled: boolean;
  evses: StationEvse[];
  // The units of a station with several charger boxes, each its own charger
  // for drivers. Empty for a station without units.
  units?: StationUnit[];
  // The time zone of the site: reservation times count there (absent from older servers).
  timezone?: string | null;
  // Opening hours in the operator's own words (absent from older servers).
  hoursOfOperation?: string | null;
  // The whole charger cannot charge: disabled, a firmware install or a fault (absent from older servers).
  stationUnavailable?: boolean;
  maintenance: { active: boolean; plannedEndAt?: string | null; message?: string | null } | null;
}

export function useNearbyChargers(coords: { lat: number; lng: number } | null) {
  return useQuery({
    queryKey: ['chargers', 'nearby', coords?.lat ?? null, coords?.lng ?? null],
    queryFn: () =>
      api.get<NearbyStation[]>(
        `/v1/portal/chargers/nearby?lat=${String(coords?.lat)}&lng=${String(coords?.lng)}&radius=50&limit=20`,
      ),
    enabled: coords != null,
  });
}

export function useSearchChargers(query: string) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: ['chargers', 'search', trimmed],
    queryFn: () =>
      api.get<SearchStation[]>(`/v1/portal/chargers/search?q=${encodeURIComponent(trimmed)}`),
    enabled: trimmed.length > 0,
  });
}

// GET /v1/portal/chargers/:stationId/pricing. Prices are decimal strings in
// major units of the company currency ("0.2152"), entered in `taxBasis` (net
// or gross). taxRate is a decimal string ("0.19"). Show prices through
// priceForDisplay (@/lib/price-display) as the driver chose.
export interface PriceParts {
  pricePerKwh: string | null;
  pricePerMinute: string | null;
  pricePerSession: string | null;
  idleFeePricePerMinute: string | null;
  /** The fee of a reservation per minute (absent from older servers). */
  reservationFeePerMinute?: string | null;
  taxRate: string | null;
}

// Every optional field is absent from older servers: the app then shows what
// the server sends and claims nothing about the rest.
export interface PricingInfo extends PriceParts {
  currency: string;
  isFreeVend?: boolean;
  // How the tariff prices are entered: 'net' or 'gross' (company.taxBasis).
  taxBasis?: string;
  // Free or paid for this driver per EVSE, as the start decides it (a mixed
  // EVSE counts every kind it may be priced at).
  evseFree?: { evseId: number; free: boolean; chargingKind?: 'ac' | 'dc' | null }[];
  // How the driver pays a session started here: account means the fleet pays
  // and no card is needed. Null at a free vend site.
  billing?: DriverBilling | null;
  // The AC and DC prices of a station with AC and DC EVSEs whose prices
  // differ (AC and DC tariffs, CSMS v0.1.52). Empty or absent otherwise.
  byChargingKind?: ChargingKindPrice[];
  // The current per phase load management holds an AC session to on this
  // tariff, only while it manages the station (CSMS v0.1.53). Null or absent
  // for none.
  maxCurrentA?: number | null;
  // The kind of every EVSE of the station, or null for a station with AC and
  // DC EVSEs (CSMS v0.1.53).
  chargingKind?: 'ac' | 'dc' | null;
  // When these prices apply, and the time zone of the site it counts in.
  restrictions?: TariffRestrictions | null;
  timezone?: string | null;
  // Minutes after charging ended before the idle fee starts, 0 for at once.
  idleGraceMinutes?: number;
  // True when the price can change while the session charges.
  priceChangesDuringSession?: boolean;
  // The prices of other times that differ, the most specific first.
  otherPrices?: OtherPrice[];
  // The prices that follow these within the next hours.
  nextPrices?: NextPrice[];
  // What the start holds on the credit card, null when nothing is held.
  holdCents?: number | null;
}

export interface OtherPrice extends PriceParts {
  /** Null: every time the other prices do not name. */
  restrictions: TariffRestrictions | null;
  chargingKind: 'ac' | 'dc' | null;
  /** True for prices `nextPrices` lists too. */
  isNext?: boolean;
}

export interface NextPrice extends PriceParts {
  startsAt: string;
  chargingKind: 'ac' | 'dc' | null;
}

// Whether charging on the EVSE is free for the driver (the reply's evseFree),
// or null when the reply does not say (an older server, no EVSE picked).
export function evseIsFree(
  pricing: PricingInfo | undefined,
  evseId: number | null,
): boolean | null {
  if (pricing == null || evseId == null) return null;
  return pricing.evseFree?.find((e) => e.evseId === evseId)?.free ?? null;
}

export interface ChargingKindPrice extends PriceParts {
  chargingKind: 'ac' | 'dc';
  restrictions?: TariffRestrictions | null;
  // The current per phase this kind gets on the tariff (AC only).
  maxCurrentA?: number | null;
}

export function usePricing(stationId: string) {
  return useQuery({
    queryKey: ['pricing', stationId],
    queryFn: () =>
      api.get<PricingInfo>(`/v1/portal/chargers/${encodeURIComponent(stationId)}/pricing`),
    enabled: stationId.length > 0,
    staleTime: 60_000,
  });
}

export interface RoamingStation {
  id: number;
  partnerId: string;
  countryCode: string;
  partyId: string;
  locationId: string;
  name: string | null;
  address: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  evseCount: number;
}

export function useSearchRoaming(query: string) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: ['chargers', 'roaming', trimmed],
    queryFn: () =>
      api.get<RoamingStation[]>(`/v1/portal/chargers/roaming?q=${encodeURIComponent(trimmed)}`),
    enabled: trimmed.length > 0,
  });
}

export function useStation(stationId: string) {
  return useScreenQuery({
    queryKey: ['station', stationId],
    queryFn: () => api.get<StationDetail>(`/v1/portal/chargers/${encodeURIComponent(stationId)}`),
    enabled: stationId.length > 0,
    // Connector status (plugged/unplugged, charging, faulted) changes on the
    // station side with no push channel to the app. Poll while the detail
    // screen is open so plug/unplug reflects within ~4s; polling stops on
    // unmount and pauses when the app is backgrounded (focusManager). Override
    // the global staleTime so focus always refetches.
    // A charger that does not exist is asked for once.
    refetchInterval: (q) =>
      q.state.error instanceof ApiError && q.state.error.status === 404 ? false : 4000,
    staleTime: 0,
  });
}

// The prices a scanned charger shows before anybody signs in, from the public
// guest configuration of the port. Null when the server sends none.
export function useGuestPricing(stationId: string | null, evseId: number | null) {
  return useQuery({
    queryKey: ['guest-pricing', stationId, evseId],
    queryFn: () =>
      api
        .get<{ pricing?: PricingInfo | null }>(
          `/v1/portal/guest/charger-config/${encodeURIComponent(stationId ?? '')}/${String(evseId)}`,
        )
        .then((r) => r.pricing ?? null),
    enabled: stationId != null && evseId != null,
  });
}

interface StartResult {
  chargingSessionId: string;
}

/** The answer of a start was lost, and no session of the driver runs at the charger. */
export class StartNotConfirmedError extends Error {}

/** The answer of a start was lost, and the server could not be asked what became of it. */
export class StartUncheckedError extends Error {}

/** How many answers without a session end the search: the server records a session at once. */
const START_ANSWERS = 2;

/** Whether the start may have worked: no answer, or a failure in the middle of the work. */
function mayHaveStarted(err: unknown): boolean {
  return isLostAnswer(err) || (err instanceof ApiError && err.code === 'INTERNAL_ERROR');
}

/**
 * The session a start with a lost answer made. A driver has at most one, so a
 * running session at this charger is the one.
 */
async function findStartedSession(stationId: string): Promise<string> {
  const found = await lookUp(
    async () => {
      const rows = await api.getData<{ id: string; stationId: string | null }>(
        '/v1/portal/chargers/sessions/active',
      );
      return rows.find((s) => s.stationId === stationId)?.id ?? null;
    },
    { answers: START_ANSWERS },
  );
  if (found.kind === 'found') return found.value;
  throw found.kind === 'absent'
    ? new StartNotConfirmedError('No session after the start')
    : new StartUncheckedError('No answer to the start');
}

interface StartInput {
  stationId: string;
  evseId: number;
  paymentMethodId?: number;
  /** The answer was lost: the app is finding out whether charging started. */
  onLostAnswer?: () => void;
}

export function useStartCharging() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: StartInput): Promise<{ sessionId: string }> => {
      try {
        const reply = await api.post<StartResult>(
          `/v1/portal/chargers/${encodeURIComponent(input.stationId)}/evse/${String(input.evseId)}/start`,
          input.paymentMethodId != null ? { paymentMethodId: input.paymentMethodId } : {},
        );
        return { sessionId: reply.chargingSessionId };
      } catch (err) {
        // The request may have arrived: never offer a second start before that is clear.
        if (!mayHaveStarted(err)) throw err;
        input.onLostAnswer?.();
        return { sessionId: await findStartedSession(input.stationId) };
      }
    },
    // Also after a start that is not clear: Home and the charger show what runs.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['sessions', 'active'] });
    },
  });
}

interface CheckStatusResult {
  connectorStatus: ConnectorStatus;
}

export function checkConnectorStatus(
  stationId: string,
  evseId: number,
): Promise<CheckStatusResult> {
  return api.post<CheckStatusResult>(
    `/v1/portal/chargers/${encodeURIComponent(stationId)}/evse/${String(evseId)}/check-status`,
    {},
  );
}
