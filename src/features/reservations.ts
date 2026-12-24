// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { ReservationCharge, ReservationFee, ReservationQuote } from '@/lib/reservation-fee';

// Shape returned by GET /v1/portal/reservations. stationOcppId is the station
// identity; startsAt is null for immediately-active reservations.
export interface ReservationItem {
  id: string;
  reservationId: number;
  stationOcppId: string;
  status: 'scheduled' | 'active' | 'used' | 'cancelled' | 'expired' | 'system_cancelled' | string;
  startsAt: string | null;
  expiresAt: string;
  createdAt: string;
  // The clock the times count on. This and the fields below are absent from
  // older servers.
  siteTimezone?: string | null;
  // What cancelling costs inside the window, tax included, on the terms the
  // reservation was made with. Null without a fee or when it is not open.
  cancellationFee?: ReservationFee | null;
  // What it costs when nobody comes before it expires. Null as above.
  noShowFee?: ReservationFee | null;
  // What was charged for it outside a charging session.
  charges?: ReservationCharge[];
}

// POST /v1/portal/reservations body. stationId is the OCPP station identifier,
// expiresAt is required, startsAt is optional (omit for an immediate window).
export interface CreateReservationInput {
  stationId: string;
  evseId?: number;
  startsAt?: string;
  expiresAt: string;
}

interface ReservationCreated {
  id: string;
  reservationId: number;
  stationId: string;
  driverId: string | null;
  status: string;
  expiresAt: string;
  createdAt: string;
}

const RESERVATIONS_KEY = ['reservations'] as const;

// Statuses shown under the "upcoming" tab. Everything else is past.
export const UPCOMING_RESERVATION_STATUSES = new Set(['scheduled', 'active', 'in_use']);

// Statuses the driver can still cancel: not the one being charged on.
export const CANCELLABLE_RESERVATION_STATUSES = new Set(['scheduled', 'active']);

export function useReservations() {
  return useQuery({
    queryKey: RESERVATIONS_KEY,
    queryFn: () => api.getData<ReservationItem>('/v1/portal/reservations'),
  });
}

// Detail shape from GET /v1/portal/reservations/:id. sessionId is set only when
// the reservation was used to start a session (links to the session detail).
export interface ReservationDetail extends ReservationItem {
  siteName: string | null;
  siteAddress: string | null;
  siteCity: string | null;
  siteState: string | null;
  evseId: number | null;
  updatedAt: string;
  sessionId: string | null;
  // The reservation fee inside the cost of that session (absent from older servers).
  sessionFeeCents?: number | null;
  sessionCurrency?: string | null;
}

export function useReservation(id: string) {
  return useQuery({
    queryKey: ['reservation', id],
    queryFn: () => api.get<ReservationDetail>(`/v1/portal/reservations/${encodeURIComponent(id)}`),
    enabled: id.length > 0,
  });
}

export function useCreateReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReservationInput) =>
      api.post<ReservationCreated>('/v1/portal/reservations', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: RESERVATIONS_KEY });
    },
  });
}

export interface QuoteWindow {
  stationId: string;
  evseId?: number;
  /** ISO times. Without a start the reservation starts now. */
  startsAt?: string;
  expiresAt: string;
}

/** What a reservation for the window would cost (404 on an older server). */
export function useReservationQuote({ stationId, evseId, startsAt, expiresAt }: QuoteWindow) {
  const query = [
    `expiresAt=${encodeURIComponent(expiresAt)}`,
    ...(evseId != null ? [`evseId=${String(evseId)}`] : []),
    ...(startsAt != null ? [`startsAt=${encodeURIComponent(startsAt)}`] : []),
  ].join('&');
  return useQuery({
    queryKey: ['reservation-quote', stationId, query],
    queryFn: () =>
      api.get<ReservationQuote>(
        `/v1/portal/chargers/${encodeURIComponent(stationId)}/reservation-quote?${query}`,
      ),
    // The amounts of the last window stay while the next one loads.
    placeholderData: (previous: ReservationQuote | undefined) => previous,
  });
}

/** What the cancel took. An older server sends the status only. */
interface CancelReply {
  cancellationFeeChargedCents?: number;
  feeChargeFailed?: boolean;
}

export function useCancelReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.del<CancelReply | undefined>(`/v1/portal/reservations/${encodeURIComponent(id)}`),
    onSuccess: (_reply, id) => {
      void qc.invalidateQueries({ queryKey: RESERVATIONS_KEY });
      void qc.invalidateQueries({ queryKey: ['reservation', id] });
      // The fee is a line of Activity and the monthly statement.
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    },
  });
}
