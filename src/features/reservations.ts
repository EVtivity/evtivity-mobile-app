// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useReservationsEnabled } from '@/features/app-info';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { isLostAnswer, lookUp } from '@/lib/lost-answer';
import { sessionEpoch } from '@/lib/session';
import { useScreenQuery } from '@/lib/use-screen-query';
import type { ReservationCharge, ReservationFee, ReservationQuote } from '@/lib/reservation-fee';

/** Why a reservation was cancelled, as far as its driver needs to know. */
export type ReservationCancelCause =
  'port_in_use' | 'station_unavailable' | 'not_confirmed' | 'not_available' | 'operator';

/** What a cancel costs now, tax included. */
export type CancelPrice = ReservationFee & { currency: string };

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
  // What a cancel costs now, decided by the server (grossCents 0: free). Absent
  // from older servers and when the server could not work it out.
  cancellationFeeNow?: CancelPrice | null;
  // What it costs when nobody comes before it expires. Null as above.
  noShowFee?: ReservationFee | null;
  // Why it was cancelled when the driver did not do it.
  cancelCause?: ReservationCancelCause | null;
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
  /** The fees the driver was shown (the quote's): with others none is made. */
  agreedTermsKey?: string;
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

export function useReservations(enabled = true) {
  // Made and cancelled in the portal, too: read again whenever the list comes into view.
  return useScreenQuery({
    queryKey: RESERVATIONS_KEY,
    queryFn: () => api.getData<ReservationItem>('/v1/portal/reservations'),
    staleTime: 0,
    enabled,
  });
}

/**
 * Whether the app offers the reservations. While the operator has them off, a driver who still
 * has an upcoming one keeps the way to it. The list is read for that only while they are off.
 */
export function useReservationsShown(): boolean {
  const enabled = useReservationsEnabled();
  const signedIn = useAuth((s) => s.status === 'authenticated');
  const { data } = useReservations(!enabled && signedIn);
  return enabled || (data ?? []).some((r) => UPCOMING_RESERVATION_STATUSES.has(r.status));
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
  return useScreenQuery({
    queryKey: ['reservation', id],
    queryFn: () => readReservation(id),
    enabled: id.length > 0,
    staleTime: 0,
  });
}

/** The answer of a reservation was lost, and the lookup did not find it (or could not look). */
export class ReservationLostError extends Error {
  constructor(readonly lookup: 'absent' | 'unknown') {
    super('No answer to the reservation');
  }
}

// The try whose answer was lost and that no reservation was found for. It may
// still arrive, so the next try looks for it first: a second reservation would
// cost its own fees. Kept outside the screen, which the driver may leave.
let openTry: { input: CreateReservationInput; session: number } | null = null;

const at = (time: string | null | undefined): number | null =>
  time != null ? new Date(time).getTime() : null;

/** The reservation a request made: the same charger and, to the millisecond, the same window. */
async function findReservation(input: CreateReservationInput): Promise<ReservationItem | null> {
  const rows = await api.getData<ReservationItem>('/v1/portal/reservations');
  return (
    rows.find(
      (r) =>
        r.stationOcppId === input.stationId &&
        at(r.expiresAt) === at(input.expiresAt) &&
        (input.startsAt == null || at(r.startsAt) === at(input.startsAt)) &&
        (UPCOMING_RESERVATION_STATUSES.has(r.status) || r.status === 'used'),
    ) ?? null
  );
}

/** Whether the lost try of this driver made its reservation after all. */
async function lostTryWorked(): Promise<boolean> {
  if (openTry == null || openTry.session !== sessionEpoch()) return false;
  if ((await findReservation(openTry.input)) == null) return false;
  openTry = null;
  return true;
}

interface CreateReservationCall {
  input: CreateReservationInput;
  /** The answer was lost: the app is finding out what happened. */
  onLostAnswer?: () => void;
}

/**
 * Makes a reservation. Resolves 'made', or 'made_before' when an earlier try
 * with a lost answer turns out to have worked: then no second one is made.
 */
export function useCreateReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      input,
      onLostAnswer,
    }: CreateReservationCall): Promise<'made' | 'made_before'> => {
      if (await lostTryWorked()) return 'made_before';
      try {
        await api.post<ReservationCreated>('/v1/portal/reservations', input);
      } catch (err) {
        if (!isLostAnswer(err)) {
          // Refused because of the lost try, which arrived meanwhile.
          if (await lostTryWorked()) return 'made_before';
          throw err;
        }
        openTry = { input, session: sessionEpoch() };
        onLostAnswer?.();
        const lookup = await lookUp(() => findReservation(input));
        if (lookup.kind !== 'found') throw new ReservationLostError(lookup.kind);
      }
      openTry = null;
      return 'made';
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: RESERVATIONS_KEY });
    },
  });
}

export interface QuoteWindow {
  stationId: string;
  evseId?: number;
  /** ISO time. Without a start the reservation starts now. */
  startsAt?: string;
  durationMinutes: number;
}

const MS_PER_MINUTE = 60_000;

/** The end of a window, counted from now without a start, as the booking counts it. */
export function windowEnd({ startsAt, durationMinutes }: QuoteWindow): string {
  const start = startsAt != null ? new Date(startsAt).getTime() : Date.now();
  return new Date(start + durationMinutes * MS_PER_MINUTE).toISOString();
}

/** The quote of now, when the reservation was refused because the fees changed. */
export function changedQuote(err: unknown): ReservationQuote | null {
  if (!(err instanceof ApiError) || err.code !== 'RESERVATION_FEES_CHANGED') return null;
  return (err.body as { details: ReservationQuote }).details;
}

/**
 * What a reservation for the window would cost (404 on an older server). `minute` ticks on
 * while the form is open: a reservation for now is priced at the price of now.
 */
export function useReservationQuote(window: QuoteWindow, minute: number, enabled = true) {
  const { stationId, evseId, startsAt, durationMinutes } = window;
  const qc = useQueryClient();
  const queryKey = [
    'reservation-quote',
    stationId,
    evseId ?? null,
    startsAt ?? minute,
    durationMinutes,
  ];
  const query = useQuery({
    queryKey,
    queryFn: () => {
      const params = [
        `expiresAt=${encodeURIComponent(windowEnd(window))}`,
        ...(evseId != null ? [`evseId=${String(evseId)}`] : []),
        ...(startsAt != null ? [`startsAt=${encodeURIComponent(startsAt)}`] : []),
      ];
      return api.get<ReservationQuote>(
        `/v1/portal/chargers/${encodeURIComponent(stationId)}/reservation-quote?${params.join('&')}`,
      );
    },
    enabled,
    // The amounts of the last window stay in sight while the next one loads.
    // Only a quote of this window lets the driver confirm (quoteState).
    placeholderData: (previous: ReservationQuote | undefined) => previous,
    staleTime: 0,
  });
  return {
    ...query,
    /** Shows the quote a refused reservation came back with. */
    replace: (quote: ReservationQuote) => qc.setQueryData(queryKey, quote),
  };
}

/**
 * What the app knows of the costs of a window. The driver confirms a
 * reservation only with `known`, or with `not_offered`: an older server has no
 * quote, and the app claims nothing about the costs.
 */
export type QuoteState = 'known' | 'loading' | 'failed' | 'not_offered';

export function quoteState(query: {
  data: ReservationQuote | undefined;
  error: unknown;
  isPlaceholderData: boolean;
}): QuoteState {
  if (query.data != null && !query.isPlaceholderData) return 'known';
  if (query.error == null) return 'loading';
  const { error } = query;
  // A charger or port that does not exist answers 404 with its own code.
  const noRoute =
    error instanceof ApiError &&
    error.status === 404 &&
    (error.code == null || error.code === 'NOT_FOUND');
  return noRoute ? 'not_offered' : 'failed';
}

/** What the cancel took. An older server sends the status only. */
interface CancelReply {
  cancellationFeeChargedCents?: number;
  feeChargeFailed?: boolean;
}

/** What is known about a reservation after the driver cancelled it. */
export type CancelOutcome =
  | {
      state: 'cancelled';
      /** What happened to the fee, null when nothing is known of one. */
      fee: Pick<ReservationCharge, 'status' | 'amountCents'> | null;
    }
  /** It was used or had ended before the cancel arrived. */
  | { state: 'over' }
  /** The answer was lost, and the reservation is still open. */
  | { state: 'open' }
  /** The answer was lost, and the server could not be asked. */
  | { state: 'unknown' };

function outcomeOf(reply: CancelReply | undefined): CancelOutcome {
  const amountCents = reply?.cancellationFeeChargedCents ?? 0;
  if (reply?.feeChargeFailed === true) {
    return { state: 'cancelled', fee: { status: 'failed', amountCents: 0 } };
  }
  return {
    state: 'cancelled',
    fee: amountCents > 0 ? { status: 'charged', amountCents } : null,
  };
}

/** The outcome the reservation itself shows, null while it is still open. */
async function readOutcome(id: string): Promise<CancelOutcome | null> {
  const r = await readReservation(id);
  if (CANCELLABLE_RESERVATION_STATUSES.has(r.status)) return null;
  if (r.status !== 'cancelled') return { state: 'over' };
  return {
    state: 'cancelled',
    fee: r.charges?.find((c) => c.type === 'cancellation') ?? null,
  };
}

/** Reads a reservation from the server now, never from what a screen has. */
export function readReservation(id: string): Promise<ReservationDetail> {
  return api.get<ReservationDetail>(`/v1/portal/reservations/${encodeURIComponent(id)}`);
}

/** The cancel was refused: it costs another amount than the driver agreed to. */
export function changedCancelPrice(err: unknown): CancelPrice | null {
  if (!(err instanceof ApiError) || err.code !== 'RESERVATION_CANCEL_FEE_CHANGED') return null;
  return (err.body as { details: CancelPrice }).details;
}

interface CancelCall {
  id: string;
  /** What the driver was shown and agreed to; the server charges nothing else. */
  agreedFeeCents?: number | undefined;
  onLostAnswer?: () => void;
}

/**
 * Cancels a reservation. A lost answer, and a refusal because it is no longer
 * active (the cancel before it had worked), are answered by the reservation
 * itself with what was charged.
 */
export function useCancelReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      agreedFeeCents,
      onLostAnswer,
    }: CancelCall): Promise<CancelOutcome> => {
      try {
        return outcomeOf(
          await api.del<CancelReply | undefined>(
            `/v1/portal/reservations/${encodeURIComponent(id)}${agreedFeeCents != null ? `?agreedFeeCents=${String(agreedFeeCents)}` : ''}`,
          ),
        );
      } catch (err) {
        if (err instanceof ApiError && err.code === 'RESERVATION_NOT_ACTIVE') {
          const outcome = await readOutcome(id).catch(() => null);
          if (outcome == null) throw err;
          return outcome;
        }
        if (!isLostAnswer(err)) throw err;
        onLostAnswer?.();
        const lookup = await lookUp(() => readOutcome(id));
        if (lookup.kind === 'found') return lookup.value;
        return { state: lookup.kind === 'absent' ? 'open' : 'unknown' };
      }
    },
    onSettled: (_outcome, _err, { id }) => {
      void qc.invalidateQueries({ queryKey: RESERVATIONS_KEY });
      void qc.invalidateQueries({ queryKey: ['reservation', id] });
      // The fee is a line of Activity and the monthly statement.
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    },
  });
}
