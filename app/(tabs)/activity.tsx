// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, Pressable, RefreshControl } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, Leaf, Receipt } from '@/components/icons';
import {
  ScreenBackground,
  Text,
  Card,
  Segmented,
  Spinner,
  EmptyState,
  LoadError,
} from '@/components/ui';
import { AppHeader } from '@/components/AppHeader';
import { ReservationChargeRows } from '@/components/ReservationCharges';
import { SessionRow } from '@/components/SessionRow';
import { hsl, useSurfaceTextVars } from '@/lib/theme';
import { cn } from '@/lib/cn';
import { useAuth } from '@/lib/auth';
import {
  formatCurrency,
  formatDistance,
  formatEnergyWh,
  formatMonth,
  formatNumber,
} from '@/lib/format';
import {
  useSessionsByMonth,
  useMonthlySummary,
  useMonthlySummaries,
  type MonthlySummary,
} from '@/features/sessions';
import type { ChargingSession } from '@/lib/types';
import { usePullToRefresh } from '@/lib/use-pull-to-refresh';

type Metric = 'cost' | 'energy' | 'distance';

function monthKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function monthLabel(month: string): string {
  return formatMonth(month).toUpperCase();
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-');
  return monthKey(new Date(Date.UTC(Number(y), Number(m) - 1 + delta, 1)));
}

function monthAbbrev(month: string): string {
  return formatMonth(month, { month: 'short', year: false });
}

const CHART_HEIGHT = 110;

// Sessions and reservation charges. An older server knows only the sessions.
function paidCents(s: MonthlySummary): number {
  return s.totalChargedCents ?? s.totalCostCents;
}

export default function ActivityScreen(): React.JSX.Element {
  const surfaceVars = useSurfaceTextVars();
  const { t } = useTranslation();
  const router = useRouter();
  const distanceUnit = useAuth((s) => s.driver?.distanceUnit);

  const [month, setMonth] = React.useState(() => monthKey(new Date()));
  const [metric, setMetric] = React.useState<Metric>('cost');

  const summary = useMonthlySummary(month);
  const sessions = useSessionsByMonth(month);

  // Trailing 6 months ending at the selected month, for the trend chart.
  const months = React.useMemo(
    () => Array.from({ length: 6 }, (_, k) => shiftMonth(month, k - 5)),
    [month],
  );
  const trend = useMonthlySummaries(months);

  const { refreshing, onRefresh } = usePullToRefresh(() =>
    Promise.all([summary.refetch(), sessions.refetch()]),
  );

  const isCurrentMonth = month >= monthKey(new Date());

  const metricValue = (s: MonthlySummary | undefined): number => {
    if (s == null) return 0;
    if (metric === 'cost') return paidCents(s);
    return s.totalEnergyWh; // energy and distance scale together
  };

  const summaryValue = (): string => {
    const s = summary.data;
    if (s == null) return t('common.na');
    if (metric === 'cost') return formatCurrency(paidCents(s), s.currency);
    if (metric === 'energy') return formatEnergyWh(s.totalEnergyWh);
    return formatDistance(s.totalEnergyWh, distanceUnit);
  };

  const trendValues = trend.map((q) => metricValue(q.data));
  const trendMax = Math.max(...trendValues, 1);
  const trendLoading = trend.some((q) => q.isLoading);

  const list = sessions.data ?? [];
  const charges = summary.data?.reservationCharges ?? [];

  // Sessions render as one continuous divided list (a standardized list control),
  // not per-item cards: contiguous rows on a single card surface, rounded on the
  // ends, with hairline dividers between them.
  const renderItem = React.useCallback(
    ({ item, index }: { item: ChargingSession; index: number }) => {
      const first = index === 0;
      const last = index === list.length - 1;
      return (
        <View
          style={surfaceVars}
          className={cn(
            'border-x border-white/20 bg-card/[0.85] px-5',
            first && 'rounded-t-2xl border-t',
            last && 'rounded-b-2xl border-b',
          )}
        >
          <View className={cn(!first && 'border-t border-muted-foreground/30')}>
            <SessionRow
              session={item}
              onPress={() => router.push({ pathname: '/session/[id]', params: { id: item.id } })}
            />
          </View>
        </View>
      );
    },
    [router, list.length, surfaceVars],
  );

  // The header (filters, summary, trend, links) scrolls with the virtualized
  // session list as FlashList's ListHeaderComponent, so only on-screen rows mount.
  const header = (
    <View className="gap-4">
      <AppHeader />
      <Text variant="h1">{t('activity.title')}</Text>

      <View className="flex-row items-center justify-between">
        <Pressable
          testID="activity-prev-month"
          accessibilityRole="button"
          accessibilityLabel={t('activity.previousMonth')}
          onPress={() => setMonth((m) => shiftMonth(m, -1))}
          hitSlop={12}
          className="h-10 w-10 items-center justify-center rounded-full active:opacity-70"
        >
          <ChevronLeft size={22} color="#ffffff" />
        </Pressable>
        <Text variant="h3">{monthLabel(month)}</Text>
        <Pressable
          testID="activity-next-month"
          accessibilityRole="button"
          accessibilityLabel={t('activity.nextMonth')}
          onPress={() => setMonth((m) => shiftMonth(m, 1))}
          disabled={isCurrentMonth}
          hitSlop={12}
          className="h-10 w-10 items-center justify-center rounded-full active:opacity-70"
        >
          <ChevronRight size={22} color={isCurrentMonth ? 'rgba(255, 255, 255, 0.3)' : '#ffffff'} />
        </Pressable>
      </View>

      <Segmented<Metric>
        value={metric}
        onChange={setMetric}
        segments={[
          { value: 'cost', label: t('activity.cost') },
          { value: 'energy', label: t('activity.energy') },
          { value: 'distance', label: t('activity.distance') },
        ]}
      />

      <Card className="gap-4 py-6">
        <View className="items-center gap-1">
          <Text variant="display" tabular>
            {summaryValue()}
          </Text>
          <Text variant="muted">
            {t('activity.sessionsCount', { count: summary.data?.sessionCount ?? 0 })}
          </Text>
        </View>
        {trendLoading ? (
          <Spinner size="small" />
        ) : (
          <View className="flex-row items-end justify-between gap-2">
            {months.map((mk, i) => {
              const active = mk === month;
              const value = trendValues[i] ?? 0;
              const barHeight = Math.max((value / trendMax) * CHART_HEIGHT, value > 0 ? 6 : 2);
              return (
                <Pressable
                  key={mk}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={formatMonth(mk)}
                  onPress={() => setMonth(mk)}
                  hitSlop={6}
                  className="flex-1 items-center gap-1.5 active:opacity-70"
                >
                  <View
                    style={{ height: barHeight }}
                    className={cn(
                      'w-full rounded-t-md',
                      active ? 'bg-primary' : 'bg-muted-foreground/25',
                    )}
                  />
                  <Text
                    className={cn(
                      'text-xs',
                      active ? 'font-semibold text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {monthAbbrev(mk)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </Card>

      {(summary.data?.totalCo2AvoidedKg ?? 0) > 0 && (
        <Card className="flex-row items-center gap-3">
          <Leaf size={22} color={hsl('primary')} />
          <Text variant="muted" className="flex-1">
            {t('activity.co2AvoidedLine', {
              kg: formatNumber(summary.data?.totalCo2AvoidedKg ?? 0, 1),
            })}
          </Text>
        </Card>
      )}

      <Card
        testID="activity-statement"
        className="flex-row items-center gap-3"
        onPress={() => router.push({ pathname: '/statement', params: { month } })}
      >
        <Receipt size={22} color={hsl('primary')} />
        <View className="flex-1">
          <Text variant="label">{t('activity.statement')}</Text>
          <Text variant="muted">{t('activity.viewStatement')}</Text>
        </View>
        <ChevronRight size={22} color={hsl('mutedForeground')} />
      </Card>

      {charges.length > 0 ? (
        <View testID="activity-reservation-charges" className="gap-3">
          <Text variant="h3">{t('reservationCharges.title')}</Text>
          <Card className="py-0">
            <ReservationChargeRows
              charges={charges}
              onPress={(id) => router.push({ pathname: '/reservations/[id]', params: { id } })}
            />
          </Card>
        </View>
      ) : null}

      <Text variant="h3" className="mb-1">
        {t('activity.sessions')}
      </Text>
    </View>
  );

  return (
    <ScreenBackground>
      <FlashList
        data={list}
        keyExtractor={(s) => s.id}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={
          sessions.isLoading ? (
            <Spinner />
          ) : sessions.data == null ? (
            <LoadError error={sessions.error} onRetry={() => void sessions.refetch()} />
          ) : (
            <EmptyState title={t('activity.noSessions')} />
          )
        }
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#ffffff" />
        }
      />
    </ScreenBackground>
  );
}
