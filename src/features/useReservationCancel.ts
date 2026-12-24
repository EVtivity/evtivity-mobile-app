// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useApiErrorToast, useConfirm, useToast } from '@/components/ui';
import { useFeatures } from '@/features/app-info';
import { usePaymentMethods } from '@/features/payments';
import { useCancelReservation, type ReservationItem } from '@/features/reservations';
import { creditCardLabel } from '@/lib/card-label';
import { formatCurrency } from '@/lib/format';
import { inCancellationWindow, reservationFeeLabel } from '@/lib/reservation-fee';

/**
 * Cancels a reservation: the dialog names what it costs now and which credit
 * card pays, or that it is free, and the message afterwards names what was
 * charged. The one way to cancel, for the list and the detail screen. The
 * returned cancel resolves true when the reservation was cancelled.
 */
export function useReservationCancel(): {
  cancel: (reservation: ReservationItem) => Promise<boolean>;
  cancellingId: string | null;
} {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const toast = useToast();
  const showApiError = useApiErrorToast();
  const { data: features } = useFeatures();
  const { data: cards } = usePaymentMethods();
  const { mutateAsync } = useCancelReservation();
  const [cancellingId, setCancellingId] = React.useState<string | null>(null);

  const cancel = React.useCallback(
    async (reservation: ReservationItem): Promise<boolean> => {
      const card = cards?.find((c) => c.isDefault);

      // What the cancel costs right now, or null when the app does not know.
      const costs = (): string | null => {
        if (features == null) return null;
        const windowMinutes = features.reservationCancellationWindowMinutes ?? 0;
        const due = inCancellationWindow(reservation, windowMinutes);
        const fee = reservation.cancellationFee;
        if (fee === undefined) {
          // An older server names only the setting, without the tax that is
          // charged with it: say that a fee is due, not how much.
          const set = (features.reservationCancellationFeeCents ?? 0) > 0;
          return t(set && due ? 'reservations.cancelFeeUnknown' : 'reservations.cancelMessage');
        }
        if (fee == null || !due) return t('reservations.cancelFree');
        const label = reservationFeeLabel(t, fee, features.currency);
        return card != null
          ? t('reservations.cancellationFeeWarningCard', {
              fee: label,
              card: creditCardLabel(card, t),
            })
          : t('reservations.cancellationFeeWarning', { fee: label });
      };

      const ok = await confirm({
        title: t('reservations.confirmCancelTitle'),
        message: costs() ?? t('reservations.costsUnavailable'),
        confirmText: t('reservations.cancel'),
        cancelText: t('reservations.keep'),
        destructive: true,
      });
      if (!ok) return false;
      setCancellingId(reservation.id);
      try {
        const reply = await mutateAsync(reservation.id);
        const charged = reply?.cancellationFeeChargedCents ?? 0;
        if (reply?.feeChargeFailed === true) {
          toast.show(t('reservations.cancelledFeeOpen'), 'error');
        } else if (charged > 0 && features != null) {
          const fee = formatCurrency(charged, features.currency);
          toast.show(t('reservations.cancelledCharged', { fee }), 'success');
        } else {
          toast.show(t('reservations.cancelled'), 'success');
        }
        return true;
      } catch (err) {
        showApiError(err);
        return false;
      } finally {
        setCancellingId(null);
      }
    },
    [cards, confirm, features, mutateAsync, showApiError, t, toast],
  );

  return { cancel, cancellingId };
}
