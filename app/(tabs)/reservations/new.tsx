// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, Pressable, ScrollView } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { MapPin } from '@/components/icons';
import {
  Screen,
  Text,
  Field,
  Button,
  Card,
  Badge,
  Chip,
  ChipGroup,
  Spinner,
  BackButton,
  useToast,
  useApiErrorToast,
  useConfirm,
} from '@/components/ui';
import { hsl } from '@/lib/theme';
import { formatDayKey, formatTime, formatWeekday } from '@/lib/format';
import { upcomingSlots } from '@/lib/reservation-slots';
import { SiteTimeNote } from '@/components/SiteTimeNote';
import { ReservationCosts } from '@/components/ReservationCosts';
import { ReservationsOffNote } from '@/components/ReservationsOffNote';
import { usePriceDisplay } from '@/features/price-display';
import { useFeatures, useReservationsEnabled } from '@/features/app-info';
import { useScreenFocused } from '@/lib/use-screen-query';
import {
  changedQuote,
  quoteState,
  ReservationLostError,
  useCreateReservation,
  useReservationQuote,
  windowEnd,
} from '@/features/reservations';
import {
  useSearchChargers,
  useStation,
  type SearchStation,
  type StationEvse,
} from '@/features/charge';
import { ConnectorTile } from '@/components/ConnectorTile';
import { portDisplayStatus, portReservable, type PortReservable } from '@/lib/status';
import { connectorTileTestId } from '@/lib/test-ids';

const DURATION_OPTIONS = [30, 60, 120] as const;
const DATE_DAYS = 7; // Today plus the next six days.
const MS_PER_MINUTE = 60_000;

export default function NewReservationScreen(): React.JSX.Element {
  const { t } = useTranslation();
  if (useReservationsEnabled()) return <NewReservationForm />;
  return (
    <Screen scroll>
      <BackButton />
      <Text variant="h1" className="mb-4">
        {t('reservations.new')}
      </Text>
      <ReservationsOffNote />
    </Screen>
  );
}

function NewReservationForm(): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const showApiError = useApiErrorToast();
  const confirm = useConfirm();
  const params = useLocalSearchParams<{ stationId?: string }>();
  const create = useCreateReservation();
  const features = useFeatures().data;

  const locked = params.stationId != null;
  const [stationId, setStationId] = React.useState(params.stationId ?? '');
  const [search, setSearch] = React.useState('');
  // Null means an immediate window (no startsAt), else the chosen start.
  const [startMs, setStartMs] = React.useState<number | null>(null);
  const [durationMinutes, setDurationMinutes] = React.useState<number>(60);
  const [pickedPort, setPickedPort] = React.useState<number | null>(null);
  const priceDisplay = usePriceDisplay();

  const results = useSearchChargers(search);

  // When the form opened. Render must stay pure, so slot filtering and the
  // submit button use this snapshot; onSubmit reads the live clock.
  const [openedAt] = React.useState(() => Date.now());
  // A reservation for now is priced at the price of now: quoted again each minute.
  const [minute, setMinute] = React.useState(openedAt);
  const focused = useScreenFocused();
  React.useEffect(() => {
    if (!focused) return;
    const h = setInterval(() => setMinute(Date.now()), MS_PER_MINUTE);
    return () => clearInterval(h);
  }, [focused]);

  // The times count on the clock of the site, wherever the phone is.
  const station = useStation(stationId).data;
  const timeZone = station?.timezone;
  const days = React.useMemo(
    () => upcomingSlots(openedAt, timeZone ?? undefined, DATE_DAYS),
    [openedAt, timeZone],
  );
  const chosenDay = days.find((d) => startMs != null && d.slots.includes(startMs)) ?? days[0];

  // The driver chooses the port, or the only one that can be reserved is taken.
  const reservable = (evse: StationEvse): PortReservable =>
    station == null
      ? 'no'
      : portReservable(
          evse,
          {
            isOnline: station.isOnline,
            maintenanceActive: station.maintenance?.active === true,
            stationUnavailable: station.stationUnavailable,
          },
          {
            startsAt: startMs,
            now: minute,
            busyCheckHours: features?.reservationBusyCheckHours ?? 0,
          },
        );
  const canReserve = (evse: StationEvse): boolean => ['yes', 'busy_now'].includes(reservable(evse));
  const ports = (station?.evses ?? []).filter(canReserve);
  const chosenPort =
    ports.find((e) => e.evseId === pickedPort) ?? (ports.length === 1 ? ports[0] : undefined);

  const window = {
    stationId,
    ...(chosenPort != null ? { evseId: chosenPort.evseId } : {}),
    ...(startMs != null ? { startsAt: new Date(startMs).toISOString() } : {}),
    durationMinutes,
  };

  const quote = useReservationQuote(window, minute, chosenPort != null);
  const costs = quoteState(quote);
  // Never a booking without its price, or with the price of another window.
  const canConfirm =
    chosenPort != null && priceDisplay != null && (costs === 'known' || costs === 'not_offered');

  const onSubmit = async (): Promise<void> => {
    const nowMs = Date.now();
    // The chosen time may have passed while the form was open.
    if (startMs != null && startMs <= nowMs) {
      toast.show(t('errors.RESERVATION_STARTS_IN_PAST'), 'error');
      return;
    }
    const { durationMinutes: _minutes, ...place } = window;
    const agreedTermsKey = quote.data?.termsKey;
    try {
      const made = await create.mutateAsync({
        input: {
          ...place,
          expiresAt: windowEnd(window),
          ...(agreedTermsKey != null ? { agreedTermsKey } : {}),
        },
        onLostAnswer: () => toast.show(t('reservations.checking')),
      });
      toast.show(
        t(made === 'made' ? 'reservations.createSuccess' : 'reservations.madeBefore'),
        'success',
      );
      router.back();
    } catch (err) {
      if (!(err instanceof ReservationLostError)) {
        // The form shows the new fees, and the driver confirms again or not.
        const changed = changedQuote(err);
        if (changed != null) quote.replace(changed);
        showApiError(err);
        return;
      }
      await confirm({
        title: t('common.connectionLost'),
        message: t(err.lookup === 'absent' ? 'reservations.notMade' : 'reservations.createUnknown'),
        confirmText: t('common.ok'),
        notice: true,
      });
    }
  };

  return (
    <Screen scroll>
      <BackButton />
      <Text variant="h1" className="mb-4">
        {t('reservations.new')}
      </Text>

      {locked ? (
        <Field label={t('reservations.station')} value={stationId} editable={false} />
      ) : stationId !== '' ? (
        <View className="gap-2">
          <Text variant="label">{t('reservations.station')}</Text>
          <Card flat className="flex-row items-center justify-between">
            <View className="flex-1 flex-row items-center gap-2 pr-2">
              <MapPin size={18} color={hsl('primary')} />
              <Text variant="title">{stationId}</Text>
            </View>
            <Button
              title={t('common.search')}
              variant="ghost"
              size="sm"
              onPress={() => setStationId('')}
            />
          </Card>
        </View>
      ) : (
        <View className="gap-2">
          <Field
            testID="reservation-station"
            label={t('reservations.station')}
            value={search}
            onChangeText={setSearch}
            placeholder={t('charge.searchPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {results.isFetching ? (
            <Spinner />
          ) : search.trim() !== '' && (results.data?.length ?? 0) === 0 ? (
            <Text variant="muted">{t('charge.noResults')}</Text>
          ) : (
            <View className="gap-2">
              {(results.data ?? []).map((s: SearchStation) => (
                <Pressable
                  key={s.stationId}
                  onPress={() => {
                    setStationId(s.stationId);
                    setSearch('');
                  }}
                >
                  <Card flat className="flex-row items-center justify-between">
                    <View className="flex-1 pr-2">
                      <Text variant="title">{s.stationId}</Text>
                      {s.siteName != null ? <Text variant="muted">{s.siteName}</Text> : null}
                    </View>
                    <Badge
                      label={s.isOnline ? t('reservations.online') : t('reservations.offline')}
                      variant={s.isOnline ? 'success' : 'secondary'}
                    />
                  </Card>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      )}

      {station != null ? (
        <View testID="reservation-ports" className="gap-2">
          <Text variant="label">{t('reservations.choosePort')}</Text>
          <View className="flex-row flex-wrap gap-3">
            {station.evses.map((evse) => {
              const status = evse.connectors[0]?.status ?? 'unavailable';
              const state = reservable(evse);
              return (
                <ConnectorTile
                  key={evse.evseId}
                  testID={connectorTileTestId(evse.evseId)}
                  connectors={evse.connectors}
                  status={
                    evse.reserved && status === 'available'
                      ? 'reserved'
                      : portDisplayStatus(status, canReserve(evse))
                  }
                  note={
                    state === 'busy_now'
                      ? t('reservations.portBusyNow')
                      : state === 'later_only'
                        ? t('reservations.portNeedsLaterStart')
                        : null
                  }
                  port={evse.evseId}
                  selected={evse.evseId === chosenPort?.evseId}
                  disabled={!canReserve(evse)}
                  onPress={() => setPickedPort(evse.evseId)}
                />
              );
            })}
          </View>
        </View>
      ) : null}

      <View className="gap-2">
        <Text variant="label">{t('reservations.starts')}</Text>
        <View className="flex-row flex-wrap gap-2">
          <Chip
            label={t('reservations.now')}
            active={startMs == null}
            onPress={() => setStartMs(null)}
          />
          <Chip
            label={t('reservations.schedule')}
            active={startMs != null}
            onPress={() => setStartMs(days[0]?.slots[0] ?? null)}
          />
        </View>
      </View>

      {startMs == null ? null : (
        <>
          <View className="gap-2">
            <Text variant="label">{t('reservations.date')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-2">
                {days.map((day, i) => (
                  <Chip
                    key={day.key}
                    label={
                      i === 0 && day.key === formatDayKey(openedAt, timeZone)
                        ? t('reservations.today')
                        : formatWeekday(day.slots[0], timeZone)
                    }
                    active={day === chosenDay}
                    onPress={() => setStartMs(day.slots[0] ?? null)}
                  />
                ))}
              </View>
            </ScrollView>
          </View>

          <View className="gap-2">
            <Text variant="label">{t('reservations.time')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-2">
                {(chosenDay?.slots ?? []).map((at) => (
                  <Chip
                    key={at}
                    label={formatTime(at, timeZone)}
                    active={at === startMs}
                    onPress={() => setStartMs(at)}
                  />
                ))}
              </View>
            </ScrollView>
            <SiteTimeNote timeZone={timeZone} />
          </View>
        </>
      )}

      <ChipGroup
        label={t('reservations.duration')}
        value={durationMinutes}
        onSelect={setDurationMinutes}
        options={DURATION_OPTIONS.map((m) => ({
          value: m,
          label: t('reservations.minutes', { count: m }),
        }))}
      />
      {(features?.reservationMaxHours ?? 0) > 0 ? (
        <Text variant="muted">
          {t('reservations.maxHoursHint', { hours: features?.reservationMaxHours })}
        </Text>
      ) : null}

      {chosenPort != null && priceDisplay != null ? (
        <ReservationCosts quote={quote} priceDisplay={priceDisplay} />
      ) : null}

      <Button
        testID="reservation-submit"
        title={t('common.confirm')}
        loading={create.isPending}
        disabled={!canConfirm}
        onPress={() => void onSubmit()}
        className="mt-2"
      />
    </Screen>
  );
}
