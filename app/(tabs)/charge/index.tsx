// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { QrCode, Globe } from '@/components/icons';
import {
  Screen,
  Text,
  Input,
  Button,
  Spinner,
  EmptyState,
  LoadError,
  Segmented,
  Card,
  Badge,
  useToast,
} from '@/components/ui';
import { AppHeader } from '@/components/AppHeader';
import { StationCard } from '@/components/StationCard';
import { hsl } from '@/lib/theme';
import { usePriceDisplay } from '@/features/price-display';
import { listPriceLines } from '@/lib/price-rows';
import {
  useNearbyChargers,
  useSearchChargers,
  useSearchRoaming,
  type RoamingStation,
} from '@/features/charge';
import { useFeatures } from '@/features/app-info';
import { usePosition, type Position } from '@/features/position';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { stationCardTestId } from '@/lib/test-ids';
import { chargerKey, chargerRouteParams } from '@/lib/station-units';

type Mode = 'local' | 'roaming';

export default function ChargeScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const priceDisplay = usePriceDisplay();

  const [mode, setMode] = React.useState<Mode>('local');
  const [query, setQuery] = React.useState('');
  const [roamingQuery, setRoamingQuery] = React.useState('');
  const position = usePosition();
  const coords = position.coords;

  const features = useFeatures();
  // Roaming is an opt-in OCPI feature; the Partner Network tab shows while the
  // operator's roaming.enabled flag is on. A failed or missing read hides it,
  // and a picked partner tab falls back to ours.
  const roamingEnabled = features.data?.roamingEnabled ?? false;

  // Debounce the text before it drives a request, so typing doesn't fire a GET
  // per keystroke. The section toggle still uses the live value for instant UI.
  const debouncedQuery = useDebouncedValue(query);
  const debouncedRoamingQuery = useDebouncedValue(roamingQuery);
  const search = useSearchChargers(debouncedQuery);
  const nearby = useNearbyChargers(coords);
  const roaming = useSearchRoaming(debouncedRoamingQuery);
  const isSearching = query.trim().length > 0;
  const isRoamingSearching = roamingQuery.trim().length > 0;
  // While the debounce timer is still settling, the query is keyed on the old
  // (or empty) term, so treat that window as loading rather than flashing the
  // "no results" empty state for the new term.
  const searchPending = query.trim() !== debouncedQuery.trim();
  const roamingPending = roamingQuery.trim() !== debouncedRoamingQuery.trim();

  return (
    <Screen scroll>
      <AppHeader />
      <Text variant="h1">{t('charge.title')}</Text>

      {roamingEnabled ? (
        <Segmented<Mode>
          segments={[
            { value: 'local', label: t('charge.tabLocal') },
            { value: 'roaming', label: t('charge.tabRoaming') },
          ]}
          value={mode}
          onChange={setMode}
        />
      ) : null}

      {!roamingEnabled || mode === 'local' ? (
        <>
          <Input
            testID="charge-search"
            accessibilityLabel={t('charge.searchPlaceholder')}
            value={query}
            onChangeText={setQuery}
            placeholder={t('charge.searchPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
          />

          <Button
            testID="charge-scan"
            title={t('charge.scanQr')}
            variant="outline"
            leftIcon={<QrCode size={18} color={hsl('foreground')} />}
            onPress={() => router.push('/charge/scan')}
          />

          {isSearching ? (
            <View className="gap-3">
              <Text variant="h3">{t('common.search')}</Text>
              {search.isLoading || searchPending ? (
                <Spinner />
              ) : search.data == null ? (
                <LoadError
                  testID="charge-search-retry"
                  error={search.error}
                  onRetry={() => void search.refetch()}
                />
              ) : (search.data?.length ?? 0) === 0 ? (
                <EmptyState title={t('charge.noResults')} />
              ) : (
                search.data?.map((s, _i, rows) => (
                  <StationCard
                    key={chargerKey(s.stationId, s.unitId)}
                    testID={stationCardTestId(s.stationId, s.unitId)}
                    name={s.siteName ?? s.stationId}
                    unitName={s.unitName}
                    stationId={s.stationId}
                    address={[s.siteAddress, s.siteCity].filter(Boolean).join(', ') || null}
                    isOnline={s.isOnline}
                    availableCount={s.availableCount}
                    evseCount={s.evseCount}
                    prices={listPriceLines(s.pricing, priceDisplay, t)}
                    onPress={() =>
                      router.push({
                        pathname: '/charge/[stationId]',
                        params: chargerRouteParams(s, rows),
                      })
                    }
                  />
                ))
              )}
            </View>
          ) : (
            <View className="gap-3">
              <Text variant="h3">{t('charge.nearby')}</Text>
              {coords == null ? (
                <PositionState position={position} />
              ) : nearby.isLoading ? (
                <Spinner />
              ) : nearby.data == null ? (
                <LoadError error={nearby.error} onRetry={() => void nearby.refetch()} />
              ) : nearby.data.length === 0 ? (
                <EmptyState title={t('charge.noResults')} description={t('charge.noneNearby')} />
              ) : (
                nearby.data?.map((s, _i, rows) => (
                  <StationCard
                    key={chargerKey(s.stationId, s.unitId)}
                    testID={stationCardTestId(s.stationId, s.unitId)}
                    name={s.siteName ?? s.stationId}
                    unitName={s.unitName}
                    stationId={s.stationId}
                    address={s.siteAddress}
                    isOnline={s.isOnline}
                    availableCount={s.availableCount}
                    evseCount={s.evseCount}
                    prices={listPriceLines(s.pricing, priceDisplay, t)}
                    distanceKm={s.distanceKm}
                    onPress={() =>
                      router.push({
                        pathname: '/charge/[stationId]',
                        params: chargerRouteParams(s, rows),
                      })
                    }
                  />
                ))
              )}
            </View>
          )}
        </>
      ) : (
        <>
          <Input
            testID="charge-roaming-search"
            accessibilityLabel={t('charge.roamingSearchPlaceholder')}
            value={roamingQuery}
            onChangeText={setRoamingQuery}
            placeholder={t('charge.roamingSearchPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
          />

          <View className="gap-3">
            {!isRoamingSearching ? (
              <EmptyState
                icon={<Globe size={40} color={hsl('mutedForeground')} />}
                title={t('charge.roamingPrompt')}
              />
            ) : roaming.isLoading || roamingPending ? (
              <Spinner />
            ) : roaming.data == null ? (
              <LoadError
                testID="charge-roaming-retry"
                error={roaming.error}
                onRetry={() => void roaming.refetch()}
              />
            ) : (roaming.data?.length ?? 0) === 0 ? (
              <EmptyState title={t('charge.noResults')} />
            ) : (
              roaming.data?.map((s) => (
                <RoamingCard
                  key={s.id}
                  station={s}
                  onPress={() => toast.show(t('charge.roamingComingSoon'))}
                />
              ))
            )}
          </View>
        </>
      )}
    </Screen>
  );
}

// Why Nearby shows no chargers, and what the driver can do about it.
function PositionState({ position }: { position: Position }): React.JSX.Element {
  const { t } = useTranslation();
  if (position.state === 'finding') {
    return (
      <View accessible accessibilityLabel={t('charge.locationFinding')}>
        <Spinner />
      </View>
    );
  }
  const off = position.state === 'off';
  return (
    <EmptyState
      title={t(off ? 'charge.locationOffTitle' : 'charge.locationNotFoundTitle')}
      description={t('charge.locationOffBody')}
      action={
        <Button
          testID="charge-position"
          title={off ? t('charge.locationOn') : t('common.retry')}
          onPress={position.turnOn}
        />
      }
    />
  );
}

function RoamingCard({
  station,
  onPress,
}: {
  station: RoamingStation;
  onPress: () => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const locationLine = [station.city, station.address]
    .filter((p) => p != null && p.length > 0)
    .join(', ');
  return (
    <Card onPress={onPress} className="gap-3">
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-1">
          <Text variant="title" numberOfLines={1}>
            {station.name ?? station.locationId}
          </Text>
          {locationLine.length > 0 ? (
            <View className="flex-row items-center gap-1.5">
              <Globe size={13} color={hsl('mutedForeground')} />
              <Text variant="muted" className="flex-1" numberOfLines={1}>
                {locationLine}
              </Text>
            </View>
          ) : null}
        </View>
        <Badge variant="info" label={t('charge.roamingNetwork')} />
      </View>
      <Text variant="caption" className="text-muted-foreground">
        {t('charge.roamingEvseCount', { count: station.evseCount })}
      </Text>
    </Card>
  );
}
