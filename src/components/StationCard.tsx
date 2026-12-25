// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { MapPin, Zap } from '@/components/icons';
import { Card, Text, Badge } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatStationDistance } from '@/lib/format';
import { hsl } from '@/lib/theme';

interface StationCardProps {
  name: string;
  // On a station with units, the unit (charger box) this card shows: the card
  // title, with the station name under it (owner decision 2026-11-13). Null or
  // absent for a station without units.
  unitName?: string | null;
  // The number on the charger, which tells the chargers of one location apart.
  stationId: string;
  address?: string | null;
  isOnline: boolean;
  availableCount: number;
  evseCount: number;
  distanceKm?: number | null;
  /** What charging costs here now (`listPriceLines`), empty when it is not known. */
  prices?: readonly string[];
  onPress: () => void;
  testID?: string;
}

export const StationCard = React.memo(function StationCard({
  name,
  unitName,
  stationId,
  address,
  isOnline,
  availableCount,
  evseCount,
  distanceKm,
  prices = [],
  onPress,
  testID,
}: StationCardProps): React.JSX.Element {
  const { t } = useTranslation();
  const distanceUnit = useAuth((s) => s.driver?.distanceUnit);
  const hasAvail = availableCount > 0 && isOnline;
  const hasUnit = unitName != null && unitName.length > 0;
  return (
    <Card testID={testID} onPress={onPress} className="gap-3">
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-1">
          <Text
            testID={testID != null ? `${testID}-title` : undefined}
            variant="title"
            className="flex-1"
            numberOfLines={1}
          >
            {hasUnit ? unitName : name}
          </Text>
          {hasUnit ? (
            <Text
              testID={testID != null ? `${testID}-station` : undefined}
              weight="medium"
              className="text-sm text-foreground"
              numberOfLines={1}
            >
              {name}
            </Text>
          ) : null}
          {name !== stationId ? (
            <Text
              testID={testID != null ? `${testID}-number` : undefined}
              weight="medium"
              className="text-sm text-foreground"
            >
              {t('charge.chargerNumber', { station: stationId })}
            </Text>
          ) : null}
          {address != null && address.length > 0 ? (
            <View className="flex-row items-center gap-1.5">
              <MapPin size={13} color={hsl('mutedForeground')} />
              <Text variant="muted" className="flex-1" numberOfLines={1}>
                {address}
              </Text>
            </View>
          ) : null}
        </View>
        {distanceKm != null ? (
          <Text variant="caption" tabular className="text-muted-foreground">
            {formatStationDistance(distanceKm, distanceUnit)}
          </Text>
        ) : null}
      </View>
      {prices.length > 0 ? (
        <View testID={testID != null ? `${testID}-prices` : undefined}>
          {prices.map((price) => (
            <Text key={price} weight="medium" tabular className="text-sm">
              {price}
            </Text>
          ))}
        </View>
      ) : null}
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-1.5">
          <Zap size={14} color={hasAvail ? hsl('primary') : hsl('mutedForeground')} />
          <Text variant="caption" className="text-muted-foreground">
            {t('charge.availableOfTotal', { available: availableCount, total: evseCount })}
          </Text>
        </View>
        <Badge
          variant={!isOnline ? 'secondary' : hasAvail ? 'success' : 'warning'}
          label={
            !isOnline ? t('charge.offline') : hasAvail ? t('charge.available') : t('charge.inUse')
          }
        />
      </View>
    </Card>
  );
});
