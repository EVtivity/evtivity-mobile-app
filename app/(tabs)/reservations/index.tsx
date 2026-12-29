// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CalendarClock } from '@/components/icons';
import { ReservationsOffNote } from '@/components/ReservationsOffNote';
import { SiteTimeNote } from '@/components/SiteTimeNote';
import {
  Screen,
  Text,
  Card,
  Badge,
  Button,
  AddButton,
  Segmented,
  Spinner,
  EmptyState,
  LoadError,
} from '@/components/ui';
import { AppHeader } from '@/components/AppHeader';
import { hsl } from '@/lib/theme';
import { formatDateTime } from '@/lib/format';
import { reservationChargeAmount } from '@/lib/reservation-fee';
import { reservationStatusVariant } from '@/lib/status-variants';
import { useReservationsEnabled } from '@/features/app-info';
import {
  useReservations,
  CANCELLABLE_RESERVATION_STATUSES,
  UPCOMING_RESERVATION_STATUSES,
} from '@/features/reservations';
import { useReservationCancel } from '@/features/useReservationCancel';
import { usePullToRefresh } from '@/lib/use-pull-to-refresh';

type Tab = 'upcoming' | 'past';

export default function ReservationsScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();

  const enabled = useReservationsEnabled();
  const reservations = useReservations();
  const { refreshing, onRefresh } = usePullToRefresh(() => reservations.refetch());
  const { cancel, cancellingId } = useReservationCancel();

  const [tab, setTab] = React.useState<Tab>('upcoming');

  const all = reservations.data ?? [];
  const items = all.filter((r) =>
    tab === 'upcoming'
      ? UPCOMING_RESERVATION_STATUSES.has(r.status)
      : !UPCOMING_RESERVATION_STATUSES.has(r.status),
  );

  return (
    <Screen scroll refreshing={refreshing} onRefresh={onRefresh}>
      <AppHeader />
      <Text variant="h1">{t('reservations.title')}</Text>
      {enabled ? (
        <AddButton title={t('reservations.new')} onPress={() => router.push('/reservations/new')} />
      ) : (
        <ReservationsOffNote />
      )}

      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        segments={[
          { value: 'upcoming', label: t('reservations.upcoming') },
          { value: 'past', label: t('reservations.past') },
        ]}
      />

      {reservations.isLoading ? (
        <Spinner />
      ) : reservations.data == null ? (
        <LoadError error={reservations.error} onRetry={() => void reservations.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<CalendarClock size={40} color={hsl('mutedForeground')} />}
          title={t('reservations.none')}
        />
      ) : (
        <View className="gap-3">
          {items.map((r) => (
            <Card
              key={r.id}
              testID={`reservation-card-${r.id}`}
              className="gap-2"
              onPress={() => router.push({ pathname: '/reservations/[id]', params: { id: r.id } })}
            >
              <View className="flex-row items-start justify-between">
                <Text variant="h3" className="flex-1 pr-2">
                  {r.stationOcppId}
                </Text>
                <Badge
                  label={t(`reservations.status.${r.status}`, { defaultValue: r.status })}
                  variant={reservationStatusVariant(r.status)}
                />
              </View>
              <View className="gap-0.5">
                <Text className="text-sm text-muted-foreground">
                  {t('reservations.starts')}:{' '}
                  {formatDateTime(r.startsAt ?? r.createdAt, r.siteTimezone)}
                </Text>
                <Text className="text-sm text-muted-foreground">
                  {t('reservations.expires')}: {formatDateTime(r.expiresAt, r.siteTimezone)}
                </Text>
                <SiteTimeNote timeZone={r.siteTimezone} />
              </View>
              {(r.charges ?? []).map((charge) => (
                <Text key={charge.id} weight="medium" className="text-sm">
                  {t(`reservationCharges.type.${charge.type}`)}:{' '}
                  {reservationChargeAmount(charge, t)}
                </Text>
              ))}
              {CANCELLABLE_RESERVATION_STATUSES.has(r.status) ? (
                <Button
                  title={t('reservations.cancel')}
                  variant="outline"
                  size="sm"
                  loading={cancellingId === r.id}
                  disabled={cancellingId != null && cancellingId !== r.id}
                  onPress={() => void cancel(r)}
                  className="mt-1"
                />
              ) : null}
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}
