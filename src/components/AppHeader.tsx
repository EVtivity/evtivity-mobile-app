// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Star, Bell, Eye } from '@/components/icons';
import { Text } from '@/components/ui';
import { BrandLogo } from '@/components/BrandLogo';
import { NotificationsSheet } from '@/components/NotificationsSheet';
import { useUnreadCount } from '@/features/notifications';
import { useFavorites } from '@/features/favorites';
import { useWatches } from '@/features/station-watch';
import { useBranding } from '@/features/app-info';
import { APP_NAME } from '@/lib/config';
import { hsl } from '@/lib/theme';

// Global app header: operator-branded logo and company name from the CSMS, with
// Favorites and Notifications actions. The brand falls back to the bundled
// defaults until /v1/portal/branding loads.
export function AppHeader(): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();
  const unread = useUnreadCount();
  const favorites = useFavorites();
  const watches = useWatches();
  const { data: branding } = useBranding();
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const count = unread.data ?? 0;
  const hasFavorites = (favorites.data?.length ?? 0) > 0;
  const watchCount = watches.data?.length ?? 0;

  const name = branding?.name != null && branding.name !== '' ? branding.name : APP_NAME;

  return (
    <View className="mb-1 flex-row items-center justify-between">
      <View className="flex-row items-center gap-2.5">
        <BrandLogo uri={branding?.logo} />
        <Text weight="bold" className="text-2xl tracking-tight text-white">
          {name}
        </Text>
      </View>
      <View className="flex-row items-center gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('favorites.title')}
          onPress={() => router.push('/favorites')}
          hitSlop={8}
          className="h-10 w-10 items-center justify-center rounded-full bg-muted active:opacity-60"
        >
          <Star
            size={20}
            weight={hasFavorites ? 'fill' : 'regular'}
            color={hasFavorites ? hsl('warningText') : hsl('mutedForeground')}
          />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('watch.title')}
          onPress={() => router.push('/watching')}
          hitSlop={8}
          className="h-10 w-10 items-center justify-center rounded-full bg-muted active:opacity-60"
        >
          <Eye size={20} color={hsl('mutedForeground')} />
          {watchCount > 0 ? (
            <View className="absolute -right-2 -top-1 h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1.5">
              <Text
                weight="bold"
                tabular
                className="text-[11px] text-primary-foreground"
                style={{ lineHeight: 14, textAlign: 'center', includeFontPadding: false }}
              >
                {watchCount > 99 ? '99+' : watchCount}
              </Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[
            t('notifications.title'),
            ...(count > 0 ? [String(count)] : []),
          ].join(', ')}
          onPress={() => setSheetOpen(true)}
          hitSlop={8}
          className="h-10 w-10 items-center justify-center rounded-full bg-muted active:opacity-60"
        >
          <Bell size={20} color={hsl('mutedForeground')} />
          {count > 0 ? (
            <View className="absolute -right-2 -top-1 h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive px-1.5">
              <Text
                weight="bold"
                tabular
                className="text-[11px] text-white"
                style={{ lineHeight: 14, textAlign: 'center', includeFontPadding: false }}
              >
                {count > 99 ? '99+' : count}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>
      <NotificationsSheet visible={sheetOpen} onClose={() => setSheetOpen(false)} />
    </View>
  );
}
