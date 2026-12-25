// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, Text } from '@/components/ui';
import { cn } from '@/lib/cn';
import { creditCardLabel } from '@/lib/card-label';
import { formatUnitPrice } from '@/lib/format';
import { priceForDisplay, resolveTaxBasis, type PriceDisplay } from '@/lib/price-display';
import { formatWindow, reservationFeeLabel } from '@/lib/reservation-fee';
import { usePaymentMethods } from '@/features/payments';
import { quoteState, type useReservationQuote } from '@/features/reservations';

/**
 * What a reservation for the chosen window costs, before it is made: the fee
 * per minute, what it costs when nobody comes, the cancellation fee with its
 * time limit, and the credit card that pays. The API computes the amounts with
 * the engine that charges them. Mirrors ReservationCosts of the driver portal.
 */
export function ReservationCosts({
  quote,
  priceDisplay,
}: {
  quote: Pick<
    ReturnType<typeof useReservationQuote>,
    'data' | 'error' | 'isPlaceholderData' | 'refetch'
  >;
  priceDisplay: PriceDisplay;
}): React.JSX.Element | null {
  const { t } = useTranslation();
  const { data, refetch } = quote;
  const { data: cards } = usePaymentMethods();
  const state = quoteState(quote);

  if (state === 'not_offered') return null;
  if (state === 'failed') {
    // Never a booking without its price: fees that could not be read are named so.
    return (
      <Card testID="reservation-costs-error" className="gap-3">
        <Text className="text-sm">{t('reservations.costsUnavailable')}</Text>
        <Button
          size="sm"
          variant="outline"
          title={t('common.retry')}
          onPress={() => void refetch()}
        />
      </Card>
    );
  }
  if (data == null) return null;

  const { reservationFee, cancellationFee, currency } = data;
  const card = cards?.find((c) => c.isDefault);
  return (
    // The amounts of the window before are dimmed until the ones of this window are here.
    <Card testID="reservation-costs" className={cn('gap-2.5', state === 'loading' && 'opacity-50')}>
      <Text variant="title" accessibilityRole="header">
        {t('reservations.costsTitle')}
      </Text>
      {reservationFee == null && cancellationFee == null ? (
        <Text className="text-sm">{t('reservations.costsNone')}</Text>
      ) : null}
      {reservationFee != null ? (
        <View testID="reservation-cost-fee" className="gap-0.5">
          <Text weight="semibold" className="text-sm">
            {t('reservations.costsFee', {
              price: formatUnitPrice(
                priceForDisplay(
                  Number(reservationFee.pricePerMinute),
                  reservationFee.taxRate,
                  priceDisplay,
                  resolveTaxBasis(reservationFee.taxBasis),
                ),
                currency,
              ),
            })}
          </Text>
          <Text className="text-xs text-muted-foreground">
            {t('reservations.costsFeeHint', {
              max: reservationFeeLabel(
                t,
                { grossCents: reservationFee.maxGrossCents, taxRate: reservationFee.taxRate },
                currency,
              ),
            })}
          </Text>
        </View>
      ) : null}
      {cancellationFee != null ? (
        <View testID="reservation-cost-cancel" className="gap-0.5">
          <Text weight="semibold" className="text-sm">
            {t('reservations.costsCancel', {
              fee: reservationFeeLabel(t, cancellationFee, currency),
              window: formatWindow(t, cancellationFee.windowMinutes),
            })}
          </Text>
          {cancellationFee.dueNow ? (
            <Text className="text-xs text-muted-foreground">
              {t('reservations.costsCancelNow')}
            </Text>
          ) : null}
        </View>
      ) : null}
      {card != null && (reservationFee != null || cancellationFee != null) ? (
        <Text testID="reservation-cost-card" className="text-xs text-muted-foreground">
          {t('reservations.paidWith', { card: creditCardLabel(card, t) })}
        </Text>
      ) : null}
    </Card>
  );
}
