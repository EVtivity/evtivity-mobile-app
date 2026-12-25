// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, Pressable } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useLocalSearchParams, useRouter, Redirect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  Zap,
  Pause,
  DollarSign,
  Clock,
  Leaf,
  MapPin,
  Car,
  Check,
  AlertTriangle,
  CalendarClock,
  FileText,
  LifeBuoy,
} from '@/components/icons';
import {
  Screen,
  Text,
  Button,
  Card,
  Spinner,
  EmptyState,
  LoadError,
  Metric,
  Badge,
  ListRow,
  Sheet,
  BackButton,
  useToast,
  useApiErrorToast,
  useConfirm,
  OptionRow,
} from '@/components/ui';
import { SessionCharts } from '@/components/charts/SessionCharts';
import { SessionVehicleIdCard } from '@/components/SessionVehicleIdCard';
import { DetailRow as Row, SessionCostRows } from '@/components/SessionCostRows';
import { usePriceDisplay } from '@/features/price-display';
import { useFeatures, useSupportEnabled } from '@/features/app-info';
import { SessionNotes } from '@/components/SessionNotes';
import { currentPriceLine } from '@/lib/price-rows';
import { sessionCostText } from '@/lib/session-cost';
import { accountBillingStateKey } from '@/lib/fleet-billing';
import { sessionStateTestId, paymentStatusTestId, fleetBillingStateTestId } from '@/lib/test-ids';
import { useAuth } from '@/lib/auth';
import { hsl } from '@/lib/theme';
import {
  pausedBy,
  pausedLabelKey,
  sessionStatusTone,
  sessionStatusLabelKey,
  SESSION_TONE_COLOR,
} from '@/lib/status';
import { endedByFault, sessionEndReason } from '@/lib/session-end-reason';
import { paymentStatusVariant } from '@/lib/status-variants';
import {
  formatCurrency,
  formatDistance,
  formatEnergyWh,
  formatNumber,
  formatPercent,
  formatDuration,
  formatDateTime,
} from '@/lib/format';
import {
  useSession,
  useStopSession,
  STOP_SAFETY_TIMEOUT_MS,
  useSetSessionVehicle,
  useSessionPowerHistory,
  useSessionEnergyHistory,
  type SessionDetail,
} from '@/features/sessions';
import { useVehicles } from '@/features/account';
import { notifyError } from '@/lib/haptics';
import type { ChargingSession, ConnectorStatus, Vehicle } from '@/lib/types';
import { useChargingPointPath } from '@/lib/use-charging-point-path';

interface LiveSession extends ChargingSession {
  currentPowerW?: number | null;
  batteryPercent?: number | null;
  connectorStatus?: ConnectorStatus | null;
}

// The screen consumes both the live charging fields and the full detail shape.
type SessionData = LiveSession & SessionDetail;

function vehicleLabel(v: {
  make: string | null;
  model: string | null;
  year: string | null;
}): string {
  const name = [v.make, v.model].filter((p) => p != null && p !== '').join(' ');
  return v.year != null && v.year !== '' ? `${name} (${v.year})` : name;
}

type PillTone = 'success' | 'warning' | 'destructive' | 'primary';

// Big centered status badge for every session state (Charging, Idle, Completed,
// Faulted), mirroring the driver portal. Pulses only while charging.
function StatusPill({
  label,
  icon,
  tone,
  pulse,
  testID,
}: {
  label: string;
  icon: React.ReactNode;
  tone: PillTone;
  pulse: boolean;
  testID: string;
}): React.JSX.Element {
  const scale = useSharedValue(1);
  React.useEffect(() => {
    if (!pulse) {
      scale.set(1);
      return;
    }
    scale.set(
      withRepeat(withTiming(1.05, { duration: 1000, easing: Easing.inOut(Easing.ease) }), -1, true),
    );
  }, [scale, pulse]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <Animated.View
      testID={testID}
      style={[style, { backgroundColor: SESSION_TONE_COLOR[tone] }]}
      className="flex-row items-center gap-2.5 self-center rounded-full px-7 py-3.5"
    >
      {icon}
      <Text weight="bold" className="text-xl text-white">
        {label}
      </Text>
    </Animated.View>
  );
}

// Self-ticking duration: while charging it re-renders once a second in
// isolation, so the live counter never re-renders the whole screen or the charts.
function LiveDuration({
  startedAt,
  endedAt,
  active,
}: {
  startedAt: string;
  endedAt?: string | null;
  active: boolean;
}): React.JSX.Element {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!active) return;
    const h = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(h);
  }, [active]);
  return (
    <Text variant="h3" tabular numberOfLines={1} adjustsFontSizeToFit>
      {formatDuration(startedAt, endedAt)}
    </Text>
  );
}

export default function SessionScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const distanceUnit = useAuth((s) => s.driver?.distanceUnit);
  const chargingPointPath = useChargingPointPath();
  const router = useRouter();
  const supportEnabled = useSupportEnabled();
  const reservationsOn = useFeatures().data?.reservationEnabled !== false;
  const toast = useToast();
  const showApiError = useApiErrorToast();
  const confirm = useConfirm();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sid = id ?? '';
  const session = useSession(sid);
  const stop = useStopSession();
  const setVehicle = useSetSessionVehicle(sid);
  const [stopRequested, setStopRequested] = React.useState(false);
  const [vehicleSheet, setVehicleSheet] = React.useState(false);
  const vehicles = useVehicles();
  const priceDisplay = usePriceDisplay();

  const data = session.data as SessionData | undefined;
  const isActive = data?.status === 'active';
  // The API only acks the stop request; the session actually ends after the
  // OCPP roundtrip. Hold the spinner until the polled status leaves 'active'.
  // Signing out empties the data: nothing is stopping any more.
  const stopping = stopRequested && isActive;

  const power = useSessionPowerHistory(sid, isActive === true);
  const energy = useSessionEnergyHistory(sid, isActive === true);

  const onStop = React.useCallback(async () => {
    const ok = await confirm({
      title: t('charge.stopTitle'),
      message: t('charge.stopMessage'),
      confirmText: t('charge.stop'),
      destructive: true,
    });
    if (!ok) return;
    setStopRequested(true);
    stop.mutate(sid, {
      onError: (err) => {
        setStopRequested(false);
        notifyError();
        showApiError(err);
      },
    });
  }, [confirm, sid, stop, t, showApiError]);

  const onPickVehicle = React.useCallback(
    (vehicleId: string | null) => {
      setVehicleSheet(false);
      setVehicle.mutate(vehicleId, {
        onError: (err) => showApiError(err),
      });
    },
    [setVehicle, showApiError],
  );

  // Safety net: clear the spinner if the station never acks.
  React.useEffect(() => {
    if (!stopping) return;
    const h = setTimeout(() => {
      setStopRequested(false);
      toast.show(t('charge.stopTimeout'), 'error');
    }, STOP_SAFETY_TIMEOUT_MS);
    return () => clearTimeout(h);
  }, [stopping, toast, t]);

  if (id == null || id.length === 0) {
    return <Redirect href="/(tabs)" />;
  }

  if (session.isLoading) {
    return (
      <Screen>
        <Spinner />
      </Screen>
    );
  }

  if (data == null) {
    return (
      <Screen>
        <BackButton fallbackHref="/(tabs)/activity" />
        <LoadError
          error={session.error}
          onRetry={() => void session.refetch()}
          notFound={<EmptyState title={t('errors.SESSION_NOT_FOUND')} />}
        />
      </Screen>
    );
  }

  const cost = sessionCostText(data, t);
  const currentPrice = isActive
    ? currentPriceLine(data.currentPrice, data.currency, priceDisplay, t)
    : null;
  const paused = pausedBy(data);
  const chargingIdle = paused != null;
  const endReason = isActive ? null : sessionEndReason(data.stoppedReason);
  // The server also calls a charge completed that a fault ended.
  const isFaulted =
    data.status === 'failed' || (data.status as string) === 'faulted' || endedByFault(endReason);
  // Big status pill, colored from the shared tone so it matches the sessions list.
  const pillTone: PillTone = isFaulted
    ? 'destructive'
    : sessionStatusTone(data.status, chargingIdle);
  const pausedKey = pausedLabelKey(paused);
  const pillLabel =
    pausedKey != null
      ? t(pausedKey)
      : data.status === 'completed' && isFaulted
        ? t('charge.detail.endedByFault')
        : t(sessionStatusLabelKey(data.status), { defaultValue: data.status });
  const pillIcon = chargingIdle ? (
    <Pause size={24} color="#ffffff" />
  ) : isActive ? (
    <Zap size={24} color="#ffffff" />
  ) : isFaulted ? (
    <AlertTriangle size={24} color="#ffffff" />
  ) : (
    <Check size={24} color="#ffffff" />
  );
  const powerData = power.data ?? [];
  const energyData = energy.data ?? [];
  const hasChart = powerData.length > 0 || energyData.length > 0;

  const efficiency = data.vehicle?.efficiencyMiPerKwh ?? 3.5;
  const distance = formatDistance(data.energyDeliveredWh, distanceUnit, efficiency);
  const address = [data.siteAddress, data.siteCity, data.siteState].filter(Boolean).join(', ');
  // Site / Station / Unit / EVSE / Connector type on one line.
  const chargingPoint = chargingPointPath(data);
  const vehicleList = vehicles.data ?? [];

  return (
    <Screen scroll>
      <BackButton />

      {/* Status + tappable distance estimate (sets the vehicle for the estimate) */}
      <View className="items-center gap-2">
        <StatusPill
          testID={sessionStateTestId(data.status, chargingIdle)}
          tone={pillTone}
          icon={pillIcon}
          label={pillLabel}
          pulse={isActive}
        />

        <SessionNotes
          active={isActive}
          pausedBy={paused}
          // A limit that was raised since no longer pauses the car.
          limitReached={isActive && data.pausedBy === null ? null : data.limitReached}
          idleFeeStartsAt={data.idleFeeStartsAt}
          now={session.dataUpdatedAt}
        />

        <Pressable
          className="items-center active:opacity-70"
          onPress={() => setVehicleSheet(true)}
          accessibilityLabel={t('charge.detail.changeVehicle')}
        >
          {data.energyDeliveredWh != null ? (
            <Text variant="display" tabular>
              {distance}
            </Text>
          ) : null}
          <Text variant="muted" className="mt-0.5">
            {data.vehicle != null ? vehicleLabel(data.vehicle) : t('charge.detail.tapToSetVehicle')}
          </Text>
        </Pressable>

        {isActive && data.updatedAt != null ? (
          <Text className="text-xs text-muted-foreground">
            {t('charge.detail.lastUpdated', { time: formatDateTime(data.updatedAt) })}
          </Text>
        ) : null}
      </View>

      {/* Stats grid */}
      <View className="flex-row gap-3">
        <Metric
          tone="info"
          icon={<Clock size={18} color={hsl('info')} />}
          label={t('charge.live.duration')}
          valueNode={
            <LiveDuration startedAt={data.startedAt} endedAt={data.endedAt} active={isActive} />
          }
        />
        <Metric
          tone="warning"
          icon={<DollarSign size={18} color={hsl('warningText')} />}
          label={isActive ? t('charge.live.cost') : t('charge.detail.totalCost')}
          value={cost}
        />
        <Metric
          tone="success"
          icon={<Zap size={18} color={hsl('success')} />}
          label={t('charge.live.energy')}
          value={formatEnergyWh(data.energyDeliveredWh)}
        />
      </View>

      {data.co2AvoidedKg != null ? (
        <Card className="flex-row items-center gap-3">
          <View className="h-11 w-11 items-center justify-center rounded-2xl bg-success/14">
            <Leaf size={22} color={hsl('success')} />
          </View>
          <View className="flex-1">
            <Text variant="overline">{t('charge.detail.co2')}</Text>
            <Text variant="h3" tabular>
              {t('charge.detail.co2Value', { value: formatNumber(data.co2AvoidedKg, 1) })}
            </Text>
          </View>
        </Card>
      ) : null}

      {isActive && hasChart ? (
        <SessionCharts
          powerData={powerData}
          energyData={energyData}
          currentPowerW={data.currentPowerW}
          energyDeliveredWh={data.energyDeliveredWh}
        />
      ) : null}

      {isActive ? (
        <Button
          title={stopping || stop.isPending ? t('charge.stopping') : t('charge.stop')}
          variant="destructive"
          loading={stopping || stop.isPending}
          onPress={() => void onStop()}
        />
      ) : null}

      {/* The vehicle id the charger sent (Autocharge) */}
      {data.vehicleCapture != null ? (
        <SessionVehicleIdCard
          sessionId={sid}
          capture={data.vehicleCapture}
          autocharge={data.autocharge === true}
          autochargeAvailable={data.autochargeAvailable === true}
          vehicle={data.vehicle}
        />
      ) : null}

      {/* Station info */}
      <Card className="flex-row items-start gap-3">
        <MapPin size={20} color={hsl('mutedForeground')} />
        <View className="flex-1">
          <Text
            testID="session-charging-point"
            variant="title"
            numberOfLines={1}
            accessibilityLabel={chargingPoint === '' ? undefined : chargingPoint}
          >
            {chargingPoint === '' ? t('charge.detail.unknownStation') : chargingPoint}
          </Text>
          {address !== '' ? <Text className="text-xs text-muted-foreground">{address}</Text> : null}
        </View>
      </Card>

      {data.reservationId != null && reservationsOn ? (
        <Card className="py-0">
          <ListRow
            title={t('charge.detail.reservation')}
            left={
              <View className="h-9 w-9 items-center justify-center rounded-xl bg-muted">
                <CalendarClock size={18} color={hsl('mutedForeground')} />
              </View>
            }
            onPress={() =>
              router.push({
                pathname: '/reservations/[id]',
                params: { id: data.reservationId ?? '' },
              })
            }
          />
        </Card>
      ) : null}

      {/* Details */}
      <Card className="gap-3">
        <Text weight="semibold" className="text-sm text-muted-foreground">
          {t('charge.detail.details')}
        </Text>
        <Row label={t('charge.detail.started')} value={formatDateTime(data.startedAt)} />
        {chargingIdle && data.idleStartedAt != null ? (
          <Row
            testID="session-idle-since"
            label={t('charge.detail.idleSince')}
            value={formatDateTime(data.idleStartedAt)}
          />
        ) : null}
        {data.endedAt != null ? (
          <Row label={t('charge.detail.ended')} value={formatDateTime(data.endedAt)} />
        ) : null}
        <Row label={t('charge.live.energy')} value={formatEnergyWh(data.energyDeliveredWh)} />
        {data.batteryPercent != null ? (
          <Row label={t('charge.detail.battery')} value={formatPercent(data.batteryPercent)} />
        ) : null}
        {currentPrice != null ? (
          <Row
            testID="session-current-price"
            label={t('charge.detail.currentPrice')}
            value={currentPrice}
          />
        ) : null}
        <SessionCostRows
          cost={cost}
          currency={data.currency}
          isActive={isActive}
          netCents={data.netCents}
          taxCents={data.taxCents}
          taxRate={data.taxRate}
          priceDisplay={priceDisplay}
          costLines={data.costLines}
        />
        {endReason != null ? (
          <Row
            testID="session-end-reason"
            label={t('charge.detail.stopReason')}
            value={t(`sessionEndReason.${endReason}`)}
          />
        ) : null}
        {data.token != null ? (
          <Row label={t('charge.detail.rfid')} value={data.token.idToken} />
        ) : null}
      </Card>

      {data.accountBilling != null && data.accountBilling.fleetName != null ? (
        <Card className="gap-3" testID="session-fleet-billing">
          <Text weight="semibold" className="text-sm text-muted-foreground">
            {t('fleetBilling.title')}
          </Text>
          <Row
            label={t('fleetBilling.fleet')}
            value={
              data.accountBilling.invoicedTo === 'member'
                ? t('fleetBilling.billedToYouVia', { fleet: data.accountBilling.fleetName })
                : data.accountBilling.fleetName
            }
          />
          <Row
            testID={fleetBillingStateTestId(data.accountBilling.state)}
            label={t('fleetBilling.status')}
            value={t(
              accountBillingStateKey(data.accountBilling.state, data.accountBilling.invoicedTo),
            )}
          />
          {data.accountBilling.invoiceId != null && data.accountBilling.invoiceId !== '' ? (
            <ListRow
              testID="session-member-invoice"
              className="border-t border-muted-foreground/30"
              title={t('fleetBilling.invoice')}
              subtitle={data.accountBilling.invoiceNumber ?? undefined}
              left={
                <View className="h-9 w-9 items-center justify-center rounded-xl bg-muted">
                  <FileText size={18} color={hsl('mutedForeground')} />
                </View>
              }
              onPress={() =>
                router.push({
                  pathname: '/account/invoices/[id]',
                  params: { id: data.accountBilling?.invoiceId ?? '' },
                })
              }
            />
          ) : null}
        </Card>
      ) : null}

      {data.payment != null ? (
        <Card className="gap-3" testID="session-payment">
          <View className="flex-row items-center justify-between">
            <Text weight="semibold" className="text-sm text-muted-foreground">
              {t('charge.detail.payment')}
            </Text>
            <Badge
              testID={paymentStatusTestId(data.payment.status)}
              label={t(`paymentStatus.${data.payment.status}`, {
                defaultValue: data.payment.status,
              })}
              variant={paymentStatusVariant(data.payment.status)}
            />
          </View>
          <Row
            label={t('charge.detail.preAuth')}
            value={formatCurrency(data.payment.preAuthAmountCents, data.payment.currency)}
          />
          <Row
            testID="session-payment-captured"
            label={t('charge.detail.captured')}
            value={formatCurrency(data.payment.capturedAmountCents, data.payment.currency)}
          />
          {data.payment.refundedAmountCents > 0 ? (
            <Row
              testID="session-payment-refunded"
              label={t('charge.detail.refunded')}
              value={formatCurrency(data.payment.refundedAmountCents, data.payment.currency)}
            />
          ) : null}
        </Card>
      ) : null}

      {supportEnabled ? (
        <Button
          testID="session-report-issue"
          title={t('charge.detail.reportIssue')}
          variant="outline"
          leftIcon={<LifeBuoy size={18} />}
          onPress={() => router.push({ pathname: '/support/new', params: { sessionId: sid } })}
        />
      ) : null}

      <Sheet
        visible={vehicleSheet}
        onClose={() => setVehicleSheet(false)}
        title={t('charge.detail.changeVehicle')}
      >
        {vehicleList.length === 0 ? (
          <View className="gap-3">
            <Text variant="muted">{t('charge.detail.noVehicles')}</Text>
            <Button
              title={t('charge.detail.addVehicle')}
              onPress={() => {
                setVehicleSheet(false);
                router.push('/account');
              }}
            />
          </View>
        ) : (
          <View className="gap-2">
            <OptionRow
              label={t('charge.detail.clearVehicle')}
              selected={data.vehicle == null}
              onPress={() => onPickVehicle(null)}
            />
            {vehicleList.map((v: Vehicle) => (
              <OptionRow
                key={v.id}
                label={vehicleLabel(v)}
                left={<Car size={20} color={hsl('primary')} />}
                selected={data.vehicle?.id === v.id}
                onPress={() => onPickVehicle(v.id)}
              />
            ))}
          </View>
        )}
      </Sheet>
    </Screen>
  );
}
