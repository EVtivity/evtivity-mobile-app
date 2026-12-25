// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { MapPin, Zap } from '@/components/icons';
import { SiteTimeNote } from '@/components/SiteTimeNote';
import {
  Screen,
  Text,
  Card,
  Badge,
  Button,
  Spinner,
  EmptyState,
  BackButton,
  LoadError,
} from '@/components/ui';
import { hsl } from '@/lib/theme';
import { formatCurrency, formatDateTime } from '@/lib/format';
import {
  formatWindow,
  freeCancelUntil,
  inCancellationWindow,
  reservationFeeLabel,
} from '@/lib/reservation-fee';
import { DetailRow as Row } from '@/components/SessionCostRows';
import { ReservationChargeRows } from '@/components/ReservationCharges';
import { useFeatures } from '@/features/app-info';
import { reservationStatusVariant } from '@/lib/status-variants';
import {
  useReservation,
  CANCELLABLE_RESERVATION_STATUSES,
  type ReservationDetail,
} from '@/features/reservations';
import { useReservationCancel } from '@/features/useReservationCancel';

// Joins the non-empty site address parts into a single readable line.
function addressLine(d: ReservationDetail): string | null {
  const parts = [d.siteAddress, d.siteCity, d.siteState].filter(
    (p) => p != null && p.trim().length > 0,
  );
  return parts.length > 0 ? parts.join(', ') : null;
}

export default function ReservationDetailScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const reservation = useReservation(id ?? '');
  const { cancel, cancellingId } = useReservationCancel();

  const data = reservation.data;
  const charges = data?.charges ?? [];

  const features = useFeatures().data;
  const windowMinutes = features?.reservationCancellationWindowMinutes ?? 0;
  // Decided by the server; the time limit below only explains it.
  const costsNow = data?.cancellationFeeNow;
  const cancellable = data != null && CANCELLABLE_RESERVATION_STATUSES.has(data.status);

  const freeUntil =
    data?.cancellationFee != null && windowMinutes > 0 && !inCancellationWindow(data, windowMinutes)
      ? freeCancelUntil(data, windowMinutes)
      : null;

  const onCancel = async (): Promise<void> => {
    if (data != null && (await cancel(data))) router.back();
  };

  return (
    <Screen scroll>
      <BackButton />
      {reservation.isLoading ? (
        <Spinner />
      ) : data == null ? (
        <LoadError
          error={reservation.error}
          onRetry={() => void reservation.refetch()}
          notFound={
            <EmptyState
              icon={<MapPin size={40} color={hsl('mutedForeground')} />}
              title={t('reservations.notFound')}
            />
          }
        />
      ) : (
        <View className="gap-4">
          <View className="flex-row items-start justify-between">
            <Text variant="h1" className="flex-1 pr-2">
              {data.stationOcppId}
            </Text>
            <Badge
              label={t(`reservations.status.${data.status}`, { defaultValue: data.status })}
              variant={reservationStatusVariant(data.status)}
            />
          </View>

          {data.status === 'cancelled' && data.cancelCause != null ? (
            <Card flat testID="reservation-cancel-cause">
              <Text className="text-sm">
                {/* A newer server may know another cause. */}
                {t(`reservations.cancelledBecause.${data.cancelCause}`, {
                  defaultValue: t('reservations.cancelledBecause.not_available'),
                })}
              </Text>
            </Card>
          ) : null}

          {data.siteName != null || addressLine(data) != null ? (
            <Card flat className="gap-1">
              {data.siteName != null ? (
                <View className="flex-row items-center gap-2">
                  <MapPin size={18} color={hsl('primary')} />
                  <Text variant="title">{data.siteName}</Text>
                </View>
              ) : null}
              {addressLine(data) != null ? (
                <Text variant="muted" className="text-sm">
                  {addressLine(data)}
                </Text>
              ) : null}
            </Card>
          ) : null}

          <Card flat className="gap-2">
            <Row
              label={t('reservations.starts')}
              value={formatDateTime(data.startsAt ?? data.createdAt, data.siteTimezone)}
            />
            <Row
              label={t('reservations.expires')}
              value={formatDateTime(data.expiresAt, data.siteTimezone)}
            />
            <Row
              label={t('reservations.created')}
              value={formatDateTime(data.createdAt, data.siteTimezone)}
            />
            <SiteTimeNote timeZone={data.siteTimezone} />
            {data.evseId != null ? (
              <Row label={t('reservations.evse')} value={String(data.evseId)} />
            ) : null}
          </Card>

          {/* What it can still cost, on the terms it was made with. */}
          {features != null && cancellable && data.cancellationFee !== undefined ? (
            <Card flat testID="reservation-cancellation-policy" className="gap-1">
              <Text variant="title">{t('reservations.cancellationPolicy')}</Text>
              {costsNow != null && costsNow.grossCents > 0 ? (
                <Text className="text-sm">
                  {t('reservations.cancelCostsNow', {
                    fee: reservationFeeLabel(t, costsNow, costsNow.currency),
                  })}
                </Text>
              ) : (
                <>
                  {data.cancellationFee != null && windowMinutes > 0 ? (
                    <Text className="text-sm">
                      {t('reservations.cancellationPolicyText', {
                        fee: reservationFeeLabel(t, data.cancellationFee, features.currency),
                        window: formatWindow(t, windowMinutes),
                      })}
                    </Text>
                  ) : null}
                  {freeUntil != null ? (
                    <Text className="text-sm">
                      {t('reservations.cancelFreeUntil', {
                        time: formatDateTime(freeUntil, data.siteTimezone),
                      })}
                    </Text>
                  ) : costsNow != null || data.cancellationFee == null || windowMinutes <= 0 ? (
                    <Text className="text-sm">{t('reservations.cancelFree')}</Text>
                  ) : null}
                </>
              )}
            </Card>
          ) : null}

          {features != null && data.noShowFee != null ? (
            <Card flat testID="reservation-no-show" className="gap-1">
              <Text variant="title">{t('reservations.noShowFeeTitle')}</Text>
              <Text className="text-sm">
                {t('reservations.noShowFeeAmount', {
                  fee: reservationFeeLabel(t, data.noShowFee, features.currency),
                })}
              </Text>
            </Card>
          ) : null}

          {charges.length > 0 || data.sessionFeeCents != null ? (
            <Card flat testID="reservation-charges">
              <Text variant="title">{t('reservationCharges.title')}</Text>
              <ReservationChargeRows charges={charges} />
              {data.sessionFeeCents != null && data.sessionCurrency != null ? (
                <View className="flex-row justify-between gap-3 py-3">
                  <Text variant="label" className="flex-1">
                    {t('reservationCharges.inSession')}
                  </Text>
                  <Text variant="label" tabular>
                    {formatCurrency(data.sessionFeeCents, data.sessionCurrency)}
                  </Text>
                </View>
              ) : null}
            </Card>
          ) : null}

          {data.sessionId != null ? (
            <Card
              className="flex-row items-center justify-between"
              onPress={() =>
                router.push({ pathname: '/session/[id]', params: { id: data.sessionId ?? '' } })
              }
            >
              <View className="flex-row items-center gap-2">
                <Zap size={18} color={hsl('primary')} />
                <Text variant="title">{t('reservations.viewSession')}</Text>
              </View>
            </Card>
          ) : null}

          {cancellable ? (
            <Button
              title={t('reservations.cancel')}
              variant="outline"
              loading={cancellingId != null}
              onPress={() => void onCancel()}
            />
          ) : null}
        </View>
      )}
    </Screen>
  );
}
