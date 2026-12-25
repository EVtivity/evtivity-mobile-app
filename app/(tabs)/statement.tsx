// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, ScrollView, RefreshControl } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Leaf } from '@/components/icons';
import {
  ScreenBackground,
  Text,
  Card,
  Spinner,
  EmptyState,
  LoadError,
  BackButton,
} from '@/components/ui';
import { hsl } from '@/lib/theme';
import { cn } from '@/lib/cn';
import {
  formatCurrency,
  formatEnergyWh,
  formatDate,
  formatMonth,
  formatNumber,
} from '@/lib/format';
import { ReservationChargeRows } from '@/components/ReservationCharges';
import { useMonthlyStatement } from '@/features/sessions';
import { StatementCostHeader, statementCostLabelKey } from '@/components/StatementCostHeader';
import { usePullToRefresh } from '@/lib/use-pull-to-refresh';

function TotalRow({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <View className="flex-row justify-between">
      <Text variant="muted">{label}</Text>
      <Text variant="label" tabular>
        {value}
      </Text>
    </View>
  );
}

export default function StatementScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ month?: string }>();
  const month = params.month ?? '';
  const router = useRouter();

  const statement = useMonthlyStatement(month);
  const { refreshing, onRefresh } = usePullToRefresh(() => statement.refetch());
  const data = statement.data;
  const sessions = data?.sessions ?? [];
  const charges = data?.reservationCharges ?? [];
  const totals = data?.totals;

  return (
    <ScreenBackground>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#ffffff" />
        }
      >
        <View className="gap-4">
          <BackButton />
          <Text variant="h1">{t('statement.title')}</Text>
          {month.length > 0 && (
            <View>
              <Text variant="h3">{formatMonth(month)}</Text>
              {data?.driverName != null && <Text variant="muted">{data.driverName}</Text>}
            </View>
          )}

          {statement.isLoading ? (
            <Spinner />
          ) : statement.data == null ? (
            <LoadError error={statement.error} onRetry={() => void statement.refetch()} />
          ) : sessions.length === 0 && charges.length === 0 ? (
            <EmptyState title={t('statement.empty')} />
          ) : (
            <>
              {/* Sessions as a standardized divided list, not per-item cards. */}
              {sessions.length > 0 ? (
                <Card className="p-0 px-5">
                  <StatementCostHeader sessions={sessions} />
                  {sessions.map((s, i) => {
                    const location =
                      [s.siteName, s.siteCity].filter((v) => v != null).join(', ') ||
                      t('common.na');
                    return (
                      <View
                        key={String(s.id)}
                        testID={`statement-row-${String(s.id)}`}
                        className={cn('py-4', i > 0 && 'border-t border-muted-foreground/30')}
                      >
                        <View className="flex-row items-start justify-between gap-3">
                          <View className="flex-1">
                            <Text variant="label">{formatDate(s.startedAt)}</Text>
                            <Text variant="muted">{location}</Text>
                          </View>
                          <View className="max-w-[50%] items-end">
                            <Text variant="label" tabular className="text-right">
                              {/* One the fleet pays is not in the total. */}
                              {s.accountBilling?.invoicedTo === 'fleet' &&
                              s.accountBilling.fleetName != null
                                ? t('fleetBilling.billedTo', { fleet: s.accountBilling.fleetName })
                                : formatCurrency(s.finalCostCents, s.currency)}
                            </Text>
                            {(s.payment?.refundedCents ?? 0) > 0 ? (
                              <Text variant="muted" tabular className="text-right">
                                {t('activity.refunded', {
                                  amount: formatCurrency(s.payment?.refundedCents, s.currency),
                                })}
                              </Text>
                            ) : null}
                            <Text variant="muted" tabular>
                              {formatEnergyWh(s.energyDeliveredWh)}
                            </Text>
                          </View>
                        </View>
                        {(s.co2AvoidedKg ?? 0) > 0 && (
                          <View className="mt-1 flex-row items-center gap-1.5">
                            <Leaf size={14} color={hsl('primary')} />
                            <Text variant="muted">
                              {t('statement.co2Row', { kg: formatNumber(s.co2AvoidedKg ?? 0, 1) })}
                            </Text>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </Card>
              ) : null}

              {charges.length > 0 ? (
                <View testID="statement-reservation-charges" className="gap-3">
                  <Text variant="h3">{t('reservationCharges.title')}</Text>
                  <Card className="py-0">
                    <ReservationChargeRows
                      charges={charges}
                      onPress={(id) =>
                        router.push({ pathname: '/reservations/[id]', params: { id } })
                      }
                    />
                  </Card>
                </View>
              ) : null}

              <Card className="gap-2">
                <Text variant="h3">{t('statement.totals')}</Text>
                <TotalRow
                  label={t('statement.sessionCount')}
                  value={String(data?.totals.sessionCount ?? 0)}
                />
                <TotalRow
                  label={t('activity.energy')}
                  value={formatEnergyWh(data?.totals.totalEnergyWh ?? 0)}
                />
                <TotalRow
                  label={t(statementCostLabelKey(sessions))}
                  value={
                    data != null
                      ? formatCurrency(data.totals.totalCostCents, data.totals.currency)
                      : t('common.na')
                  }
                />
                {(totals?.reservationFeeCents ?? 0) > 0 ? (
                  <TotalRow
                    label={t('reservationCharges.title')}
                    value={formatCurrency(totals?.reservationFeeCents, totals?.currency ?? '')}
                  />
                ) : null}
                {(totals?.refundedCents ?? 0) > 0 ? (
                  <TotalRow
                    label={t('statement.refunded')}
                    value={formatCurrency(-(totals?.refundedCents ?? 0), totals?.currency ?? '')}
                  />
                ) : null}
                {totals?.totalChargedCents != null &&
                totals.totalChargedCents !== totals.totalCostCents ? (
                  <TotalRow
                    label={t('statement.total')}
                    value={formatCurrency(totals.totalChargedCents, totals.currency)}
                  />
                ) : null}
                <TotalRow
                  label={t('activity.co2Avoided')}
                  value={t('statement.co2Row', {
                    kg: formatNumber(data?.totals.totalCo2AvoidedKg ?? 0, 1),
                  })}
                />
                {(totals?.otherCurrencySessionCount ?? 0) > 0 ? (
                  <Text testID="statement-other-currency" variant="muted">
                    {t('statement.otherCurrencyNote', {
                      count: totals?.otherCurrencySessionCount,
                      currency: totals?.currency,
                    })}
                  </Text>
                ) : null}
              </Card>
            </>
          )}
        </View>
      </ScrollView>
    </ScreenBackground>
  );
}
