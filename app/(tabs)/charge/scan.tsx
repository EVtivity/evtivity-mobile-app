// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Linking, View, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CameraView, useCameraPermissions } from 'expo-camera';
import type { Href } from 'expo-router';
import { X } from '@/components/icons';
import { Text, Button, Spinner } from '@/components/ui';
import { hsl } from '@/lib/theme';
import { scannerLinkUrl } from '@/lib/qr-link';
import { useQrLinkStore } from '@/lib/qr-link-store';

// Every charger link (a station's dynamic QR code or its static charger link)
// opens the QR link screen, which checks the host against the brand's link
// domains and the portal host of the CSMS before anything else. Anything else
// is not a charger link.
function routeForScan(data: string): Href | null {
  const url = scannerLinkUrl(data);
  if (url == null) return null;
  useQrLinkStore.getState().receive(url, Date.now());
  return { pathname: '/qr-link', params: { url } };
}

export default function ScanScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const [error, setError] = React.useState<string | null>(null);
  const handledRef = React.useRef(false);

  const onScanned = React.useCallback(
    ({ data }: { data: string }) => {
      if (handledRef.current) return;
      const route = routeForScan(data);
      if (route == null) {
        setError(t('charge.scan.invalid'));
        return;
      }
      handledRef.current = true;
      router.replace(route);
    },
    [router, t],
  );

  if (permission == null) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <Spinner />
      </SafeAreaView>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center gap-4 bg-background px-6">
        <Text variant="h3" className="text-center">
          {t('charge.scan.permissionTitle')}
        </Text>
        <Text className="text-center text-sm text-muted-foreground">
          {t(permission.canAskAgain ? 'charge.scan.permissionBody' : 'charge.scan.permissionOff')}
        </Text>
        {/* After a second no the system asks no more: only the settings help. */}
        {permission.canAskAgain ? (
          <Button
            testID="scan-grant"
            title={t('charge.scan.grant')}
            onPress={() => void requestPermission()}
          />
        ) : (
          <Button
            testID="scan-settings"
            title={t('common.openSettings')}
            onPress={() => void Linking.openSettings()}
          />
        )}
        <Button title={t('common.back')} variant="outline" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  return (
    <View className="flex-1 bg-black">
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={onScanned}
      />
      <SafeAreaView edges={['top']} className="absolute inset-x-0 top-0">
        <View className="flex-row items-center justify-between px-4 py-3">
          <Pressable
            accessibilityLabel={t('common.close')}
            onPress={() => router.back()}
            hitSlop={12}
            className="h-10 w-10 items-center justify-center rounded-full bg-black/50"
          >
            <X size={22} color="#ffffff" />
          </Pressable>
        </View>
      </SafeAreaView>
      <SafeAreaView edges={['bottom']} className="absolute inset-x-0 bottom-0">
        <View className="items-center gap-3 px-6 py-6">
          <Text weight="medium" className="text-center text-base text-white">
            {t('charge.scan.prompt')}
          </Text>
          {error != null ? (
            <>
              <View className="rounded-xl bg-destructive px-4 py-2">
                <Text weight="semibold" className="text-sm text-white">
                  {error}
                </Text>
              </View>
              <Button
                title={t('charge.scan.again')}
                variant="secondary"
                onPress={() => {
                  handledRef.current = false;
                  setError(null);
                }}
              />
            </>
          ) : null}
        </View>
      </SafeAreaView>
      <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
        <View className="h-64 w-64 rounded-2xl border-2" style={{ borderColor: hsl('primary') }} />
      </View>
    </View>
  );
}
