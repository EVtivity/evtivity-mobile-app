// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { reservationChargeAmount, type ReservationCharge } from '@/lib/reservation-fee';

/**
 * What was charged for reservations outside a charging session, one row each:
 * on the reservation, in Activity and in the monthly statement.
 */
export function ReservationChargeRows({
  charges,
  onPress,
}: {
  charges: readonly ReservationCharge[];
  /** Opens the reservation, where the row is not already on it. */
  onPress?: (reservationId: string) => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <>
      {charges.map((charge, i) => {
        const id = charge.reservationId;
        const open = onPress != null && id != null ? () => onPress(id) : undefined;
        const where = [charge.siteName, charge.stationName, formatDate(charge.chargedAt)];
        return (
          <Pressable
            key={charge.id}
            testID={`reservation-charge-${String(charge.id)}`}
            accessible
            accessibilityRole={open != null ? 'button' : undefined}
            disabled={open == null}
            onPress={open}
            className={cn(
              'flex-row items-start justify-between gap-3 py-3 active:opacity-70',
              i > 0 && 'border-t border-muted-foreground/30',
            )}
          >
            <View className="flex-1">
              <Text variant="label">{t(`reservationCharges.type.${charge.type}`)}</Text>
              <Text variant="muted">{where.filter((p) => p != null).join(' · ')}</Text>
            </View>
            <Text variant="label" tabular className="max-w-[50%] text-right">
              {reservationChargeAmount(charge, t)}
            </Text>
          </Pressable>
        );
      })}
    </>
  );
}
