// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, ScrollView, Modal, Pressable, Linking } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { MapPin, Clock, Plug, Navigation, Mail, MessageSquare, User, X } from '@/components/icons';
import {
  Screen,
  Text,
  Button,
  Card,
  Spinner,
  EmptyState,
  LoadError,
  Segmented,
  BackButton,
} from '@/components/ui';
import { LocationImageThumb } from '@/components/LocationImageThumb';
import { PopularTimesChart } from '@/components/PopularTimesChart';
import { ConnectorTile } from '@/components/ConnectorTile';
import type { ConnectorStatus } from '@/lib/types';
import { openEmail, openPhone } from '@/lib/safe-link';
import { hsl } from '@/lib/theme';
import { portDisplayStatus } from '@/lib/status';
import { chargerRouteParams, locationChargers } from '@/lib/station-units';
import {
  useLocationDetail,
  useLocationImages,
  usePopularTimes,
  useMapConfig,
} from '@/features/location';

type Dow = '0' | '1' | '2' | '3' | '4' | '5' | '6';

function staticMapUrl(lat: number, lng: number, apiKey: string): string {
  const c = `${String(lat)},${String(lng)}`;
  return `https://maps.googleapis.com/maps/api/staticmap?center=${c}&zoom=15&size=640x320&scale=2&markers=color:0x22c55e%7C${c}&key=${encodeURIComponent(apiKey)}`;
}

export default function LocationDetailScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();
  const { siteId } = useLocalSearchParams<{ siteId: string }>();
  const id = siteId ?? '';

  const detail = useLocationDetail(id);
  const images = useLocationImages(id);
  const popular = usePopularTimes(id);
  const mapConfig = useMapConfig();

  const [viewerUrl, setViewerUrl] = React.useState<string | null>(null);
  const [dow, setDow] = React.useState<Dow>(String(new Date().getDay()) as Dow);

  if (detail.isLoading) {
    return (
      <Screen>
        <Spinner />
      </Screen>
    );
  }

  if (detail.data == null) {
    return (
      <Screen>
        <BackButton fallbackHref="/charge" />
        <LoadError
          error={detail.error}
          onRetry={() => void detail.refetch()}
          notFound={<EmptyState title={t('errors.SITE_NOT_FOUND')} />}
        />
      </Screen>
    );
  }

  const data = detail.data;
  const addressLine = [
    data.address,
    data.city,
    [data.state, data.postalCode].filter(Boolean).join(' '),
  ]
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .join(', ');

  const hasCoords = data.latitude != null && data.longitude != null;
  const apiKey = mapConfig.data?.apiKey;
  const showMap = apiKey != null && apiKey.length > 0 && hasCoords;

  // Every charger of the site is one row with its ports: a station without
  // units, each unit of a station with units, and its EVSEs without a unit.
  const chargerList = locationChargers(data.chargers ?? [], data.driverChargers);
  const imageList = images.data ?? [];
  const popularForDay = (popular.data ?? []).filter((p) => p.dow === Number(dow));
  const showPopular = (popular.data ?? []).length > 0;

  const daySegments: { value: Dow; label: string }[] = [
    { value: '1', label: t('location.days.mon') },
    { value: '2', label: t('location.days.tue') },
    { value: '3', label: t('location.days.wed') },
    { value: '4', label: t('location.days.thu') },
    { value: '5', label: t('location.days.fri') },
    { value: '6', label: t('location.days.sat') },
    { value: '0', label: t('location.days.sun') },
  ];

  return (
    <Screen scroll edges={['top']}>
      <BackButton />

      <View className="gap-2">
        <Text variant="h1">{data.name}</Text>

        {addressLine.length > 0 ? (
          <View className="flex-row items-center gap-1.5">
            <MapPin size={15} color={hsl('mutedForeground')} />
            <Text className="flex-1 text-sm text-muted-foreground">{addressLine}</Text>
          </View>
        ) : null}

        {data.hoursOfOperation != null && data.hoursOfOperation.length > 0 ? (
          <View className="flex-row items-center gap-1.5">
            <Clock size={15} color={hsl('mutedForeground')} />
            <Text className="text-sm text-muted-foreground">{data.hoursOfOperation}</Text>
          </View>
        ) : null}

        <View className="flex-row items-center gap-1.5">
          <Plug size={15} color={hsl('mutedForeground')} />
          <Text className="text-sm text-muted-foreground">
            {t('location.chargerCount', {
              chargers: data.evseCount,
              available: data.availableCount,
            })}
          </Text>
        </View>
      </View>

      {chargerList.length > 0 ? (
        <View testID="location-chargers" className="gap-2">
          <Text variant="h3">{t('location.chargers')}</Text>
          {chargerList.map((charger) => (
            <Card
              key={charger.key}
              testID={`location-charger-${charger.key}`}
              className="gap-1"
              onPress={() =>
                router.push({
                  pathname: '/charge/[stationId]',
                  params: chargerRouteParams(charger, chargerList),
                })
              }
            >
              <Text variant="label">{charger.unitName ?? charger.stationName}</Text>
              {charger.unitName != null ? (
                <Text className="text-sm text-muted-foreground">{charger.stationName}</Text>
              ) : null}
              <Text className="text-sm text-muted-foreground">
                {t('charge.availableOfTotal', {
                  available: charger.availableCount,
                  total: charger.evseCount,
                })}
              </Text>
              {/* The ports of the charger, the station screen's connector tiles. */}
              <View className="mt-2 flex-row flex-wrap gap-3">
                {charger.ports.map((port) => (
                  <ConnectorTile
                    key={port.evseId}
                    testID={`location-port-${charger.key}-${String(port.evseId)}`}
                    connectors={port.connectors}
                    status={portDisplayStatus(port.status as ConnectorStatus, port.available)}
                    port={port.evseId}
                    selected={false}
                    disabled={!port.available}
                    onPress={() =>
                      router.push({
                        pathname: '/charge/[stationId]',
                        params: {
                          ...chargerRouteParams(charger, chargerList),
                          evseId: String(port.evseId),
                        },
                      })
                    }
                  />
                ))}
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      {showMap ? (
        <Card className="gap-3">
          <Image
            source={{ uri: staticMapUrl(data.latitude, data.longitude, apiKey) }}
            contentFit="cover"
            cachePolicy="memory-disk"
            style={{ width: '100%', height: 180, borderRadius: 12 }}
          />
          <Button
            title={t('location.getDirections')}
            variant="outline"
            leftIcon={<Navigation size={18} />}
            onPress={() =>
              void Linking.openURL(
                `https://www.google.com/maps/dir/?api=1&destination=${String(data.latitude)},${String(data.longitude)}`,
              )
            }
          />
        </Card>
      ) : null}

      {imageList.length > 0 ? (
        <View className="gap-2">
          <Text variant="h3">{t('location.photos')}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-3 pr-1"
          >
            {imageList.map((img) => (
              <LocationImageThumb
                key={img.id}
                siteId={id}
                imageId={img.id}
                onPress={setViewerUrl}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}

      {showPopular ? (
        <Card className="gap-4">
          <Text variant="h3">{t('location.popularTimes')}</Text>
          <Segmented<Dow> segments={daySegments} value={dow} onChange={setDow} />
          {popularForDay.length > 0 ? (
            <PopularTimesChart times={popularForDay} />
          ) : (
            <View className="h-[180px] items-center justify-center">
              <Text variant="muted">{t('location.noPopularForDay')}</Text>
            </View>
          )}
        </Card>
      ) : null}

      {data.contactName != null || data.contactEmail != null || data.contactPhone != null ? (
        <Card className="gap-3">
          <Text variant="h3">{t('location.contact')}</Text>
          {data.contactName != null && data.contactName.length > 0 ? (
            <View className="flex-row items-center gap-2">
              <User size={16} color={hsl('mutedForeground')} />
              <Text className="text-sm text-foreground">{data.contactName}</Text>
            </View>
          ) : null}
          {data.contactEmail != null && data.contactEmail.length > 0 ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => openEmail(data.contactEmail)}
              className="flex-row items-center gap-2 active:opacity-70"
            >
              <Mail size={16} color={hsl('primary')} />
              <Text className="text-sm text-primary">{data.contactEmail}</Text>
            </Pressable>
          ) : null}
          {data.contactPhone != null && data.contactPhone.length > 0 ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => openPhone(data.contactPhone)}
              className="flex-row items-center gap-2 active:opacity-70"
            >
              <MessageSquare size={16} color={hsl('primary')} />
              <Text className="text-sm text-primary">{data.contactPhone}</Text>
            </Pressable>
          ) : null}
        </Card>
      ) : null}

      <Modal
        visible={viewerUrl != null}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setViewerUrl(null)}
      >
        <View className="flex-1 bg-black/95">
          <SafeAreaView edges={['top']} className="flex-1">
            <View className="flex-row justify-end px-4 py-2">
              <Pressable
                accessibilityLabel={t('common.close')}
                onPress={() => setViewerUrl(null)}
                hitSlop={16}
                className="active:opacity-70"
              >
                <X size={28} color="#ffffff" />
              </Pressable>
            </View>
            <Pressable className="flex-1" onPress={() => setViewerUrl(null)}>
              {viewerUrl != null ? (
                <Image
                  source={{ uri: viewerUrl }}
                  contentFit="contain"
                  cachePolicy="memory-disk"
                  style={{ width: '100%', height: '100%' }}
                />
              ) : null}
            </Pressable>
          </SafeAreaView>
        </View>
      </Modal>
    </Screen>
  );
}
