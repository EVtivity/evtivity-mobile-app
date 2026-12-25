// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useApiErrorToast, useConfirm, useToast } from '@/components/ui';
import { featuresQuery } from '@/features/app-info';
import { usePaymentMethods } from '@/features/payments';
import {
  CANCELLABLE_RESERVATION_STATUSES,
  changedCancelPrice,
  readReservation,
  useCancelReservation,
  type CancelOutcome,
  type ReservationItem,
} from '@/features/reservations';
import { creditCardLabel } from '@/lib/card-label';
import { formatCurrency } from '@/lib/format';
import {
  inCancellationWindow,
  reservationFeeLabel,
  type ReservationFee,
} from '@/lib/reservation-fee';

/**
 * Cancels a reservation. The server says what the cancel costs, asked when the
 * driver taps, never from what a screen or a setting still holds; the driver
 * agrees to that amount, and the server charges no other one. When it changed in
 * between, the app asks again with the new amount. The one way to cancel, for the
 * list and the detail screen. The returned cancel resolves true when the
 * reservation was cancelled.
 */
export function useReservationCancel(): {
  cancel: (reservation: Pick<ReservationItem, 'id'>) => Promise<boolean>;
  cancellingId: string | null;
} {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const toast = useToast();
  const showApiError = useApiErrorToast();
  const qc = useQueryClient();
  const { data: cards } = usePaymentMethods();
  const { mutateAsync } = useCancelReservation();
  const [cancellingId, setCancellingId] = React.useState<string | null>(null);

  const cancel = React.useCallback(
    async ({ id }: Pick<ReservationItem, 'id'>): Promise<boolean> => {
      const card = cards?.find((c) => c.isDefault);
      const feeText = (fee: ReservationFee, currency: string): string => {
        const label = reservationFeeLabel(t, fee, currency);
        return card != null
          ? t('reservations.cancellationFeeWarningCard', {
              fee: label,
              card: creditCardLabel(card, t),
            })
          : t('reservations.cancellationFeeWarning', { fee: label });
      };

      // A server of an earlier release: worked out here, with its settings of now.
      const costsBefore = async (reservation: ReservationItem): Promise<[string, string]> => {
        const features = await qc.fetchQuery({ ...featuresQuery, staleTime: 0 });
        const windowMinutes = features.reservationCancellationWindowMinutes ?? 0;
        const due = inCancellationWindow(reservation, windowMinutes);
        const fee = reservation.cancellationFee;
        if (fee === undefined) {
          // It names only the setting, without the tax that is charged with it:
          // say that a fee is due, not how much.
          const set = (features.reservationCancellationFeeCents ?? 0) > 0;
          const key = set && due ? 'reservations.cancelFeeUnknown' : 'reservations.cancelMessage';
          return [t(key), features.currency];
        }
        const text = fee == null || !due ? t('reservations.cancelFree') : null;
        return [text ?? feeText(fee as ReservationFee, features.currency), features.currency];
      };

      const outcomeText = (
        outcome: CancelOutcome,
        currency: string,
      ): [string, 'success' | 'error'] => {
        if (outcome.state === 'over') return [t('errors.RESERVATION_NOT_ACTIVE'), 'error'];
        if (outcome.state === 'open') return [t('reservations.notCancelled'), 'error'];
        if (outcome.state === 'unknown') return [t('reservations.cancelUnknown'), 'error'];
        const { fee } = outcome;
        if (fee?.status === 'failed') return [t('reservations.cancelledFeeOpen'), 'error'];
        if (fee?.status === 'pending') return [t('reservations.cancelledFeePending'), 'success'];
        if (fee == null) return [t('reservations.cancelled'), 'success'];
        const amount = formatCurrency(fee.amountCents, currency);
        return [t('reservations.cancelledCharged', { fee: amount }), 'success'];
      };

      setCancellingId(id);
      try {
        const reservation = await readReservation(id);
        if (!CANCELLABLE_RESERVATION_STATUSES.has(reservation.status)) {
          void qc.invalidateQueries({ queryKey: ['reservations'] });
          void qc.invalidateQueries({ queryKey: ['reservation', id] });
          toast.show(t('errors.RESERVATION_NOT_ACTIVE'), 'error');
          return false;
        }
        let price = reservation.cancellationFeeNow ?? null;
        let [message, currency] =
          price != null ? ['', price.currency] : await costsBefore(reservation);
        let changed = false;
        for (;;) {
          if (price != null) {
            currency = price.currency;
            message =
              price.grossCents > 0 ? feeText(price, currency) : t('reservations.cancelFree');
          }
          const ok = await confirm({
            title: t('reservations.confirmCancelTitle'),
            message: changed ? `${t('reservations.cancelFeeChanged')} ${message}` : message,
            confirmText: t('reservations.cancel'),
            cancelText: t('reservations.keep'),
            destructive: true,
          });
          if (!ok) return false;
          try {
            const outcome = await mutateAsync({
              id,
              agreedFeeCents: price?.grossCents,
              onLostAnswer: () => toast.show(t('reservations.checking')),
            });
            const [text, tone] = outcomeText(outcome, currency);
            toast.show(text, tone);
            return outcome.state === 'cancelled';
          } catch (err) {
            price = changedCancelPrice(err);
            if (price == null) throw err;
            changed = true;
          }
        }
      } catch (err) {
        showApiError(err);
        return false;
      } finally {
        setCancellingId(null);
      }
    },
    [cards, confirm, mutateAsync, qc, showApiError, t, toast],
  );

  return { cancel, cancellingId };
}
