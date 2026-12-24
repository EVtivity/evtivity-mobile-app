// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import '../global.css';

import React from 'react';
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack, usePathname, useRouter, useSegments } from 'expo-router';
import { openRoute, pushTarget, type PushData } from '@/lib/push-route';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';

import { queryClient } from '@/lib/query';
import { ThemeProvider } from '@/lib/theme';
import { applyDriverUiTheme, useUiTheme } from '@/lib/ui-theme';
import {
  ToastProvider,
  ConfirmProvider,
  PortalHost,
  Spinner,
  useOverlayOpen,
} from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { bootstrapLanguage, applyDriverLanguage } from '@/lib/i18n';
import { registerPushToken } from '@/lib/push';
import { useAppFonts } from '@/lib/fonts';
import { useConnectionWatch } from '@/features/connection';
import { BiometricLock } from '@/components/BiometricLock';
import { AnimatedSplash } from '@/components/AnimatedSplash';
import { LegalGate } from '@/components/legal/LegalGate';
import { VerifyEmailGate } from '@/components/VerifyEmailGate';
import { useQrLinkStore } from '@/lib/qr-link-store';

// Keep the native splash up until the animated splash overlay has drawn its
// first frame, so the brand mark never flashes to a blank screen on launch.
void SplashScreen.preventAutoHideAsync();

// Redirect between the auth group and the app based on session status.
function useAuthRedirect(): void {
  const status = useAuth((s) => s.status);
  const segments = useSegments();
  const router = useRouter();

  React.useEffect(() => {
    if (status === 'loading') return;
    const inAuthGroup = segments[0] === '(auth)';
    // The charger link screen serves signed-out drivers too (sign in or pay
    // as a guest in the browser).
    const inQrLink = (segments[0] as string | undefined) === 'qr-link';
    if (status === 'unauthenticated' && !inAuthGroup && !inQrLink) {
      router.replace('/(auth)/login');
    } else if (status === 'authenticated' && inAuthGroup) {
      // A charger link that sent the driver to sign in continues there.
      const pending = useQrLinkStore.getState().current(Date.now());
      if (pending != null) {
        router.replace({ pathname: '/qr-link', params: { url: pending.url } });
      } else {
        router.replace('/(tabs)');
      }
    }
  }, [status, segments, router]);
}

// A charger link that arrived during a cold start (the system link, kept by
// +native-intent) opens its screen once the app is past loading, the biometric
// lock and the legal gate, if the router did not already land there. Each
// link opens once.
function usePendingQrLink(ready: boolean): void {
  const router = useRouter();
  const pathname = usePathname();
  const pending = useQrLinkStore((s) => s.pending);
  const opened = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!ready || pending == null || opened.current === pending.url) return;
    opened.current = pending.url;
    if (pathname === '/qr-link') return;
    if (useQrLinkStore.getState().current(Date.now()) == null) return;
    router.push({ pathname: '/qr-link', params: { url: pending.url } });
  }, [ready, pending, pathname, router]);
}

function RootNavigator(): React.JSX.Element {
  const status = useAuth((s) => s.status);
  const locked = useAuth((s) => s.locked);
  const biometricEnabled = useAuth((s) => s.biometricEnabled);
  const lock = useAuth((s) => s.lock);
  const legal = useAuth((s) => s.legal);
  const emailUnconfirmed = useAuth((s) => s.emailUnconfirmed);
  const driverLanguage = useAuth((s) => s.driver?.language);
  const driverUiTheme = useAuth((s) => s.driver?.uiTheme);
  const router = useRouter();

  // Re-arm the biometric gate whenever the app leaves the foreground, so a
  // resume always re-prompts instead of exposing the session from the switcher.
  React.useEffect(() => {
    if (!biometricEnabled) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' || next === 'inactive') lock();
    });
    return () => sub.remove();
  }, [biometricEnabled, lock]);

  // Start in the stored, account or device language before any server reply.
  React.useEffect(() => {
    void bootstrapLanguage();
  }, []);

  // Adopt the driver's server-side language preference once their profile loads,
  // unless they have made an explicit local choice.
  React.useEffect(() => {
    void applyDriverLanguage(driverLanguage);
  }, [driverLanguage]);

  // Adopt the account's theme once the profile loads (an older API without the
  // field keeps the device's copy).
  React.useEffect(() => {
    applyDriverUiTheme(driverUiTheme);
  }, [driverUiTheme]);

  // Route to the relevant area when the user taps a push notification.
  const pathname = usePathname();
  React.useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      openRoute(
        router,
        pushTarget(response.notification.request.content.data as PushData),
        pathname,
      );
    });
    return () => sub.remove();
  }, [router, pathname]);

  // Register for push once authenticated and unlocked.
  React.useEffect(() => {
    if (status === 'authenticated' && !locked) {
      void registerPushToken().catch(() => undefined);
    }
  }, [status, locked]);

  useConnectionWatch();
  useAuthRedirect();
  usePendingQrLink(
    status === 'unauthenticated' || (status === 'authenticated' && !locked && legal === 'clear'),
  );

  if (status === 'loading') return <Spinner />;
  if (status === 'authenticated' && locked) return <BiometricLock />;
  // A legal document owed (or the documents not checkable) keeps the app closed
  // behind the acceptance step, after every sign-in and on app start.
  if (status === 'authenticated' && legal !== 'clear') return <LegalGate />;
  if (status === 'authenticated' && emailUnconfirmed) return <VerifyEmailGate />;

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#0f172a' } }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="qr-link" />
    </Stack>
  );
}

// What a sheet or dialog covers is no longer read out (Android; iOS knows it
// from accessibilityViewIsModal).
function Screens({ children }: { children: React.ReactNode }): React.JSX.Element {
  const covered = useOverlayOpen();
  return (
    <View style={{ flex: 1 }} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
      {children}
    </View>
  );
}

export default function RootLayout(): React.JSX.Element {
  const [animDone, setAnimDone] = React.useState(false);
  // The splash stays up and no screen mounts until Inter is ready (see fonts.ts).
  const fontsReady = useAppFonts();
  // The session is restored meanwhile.
  const hydrate = useAuth((s) => s.hydrate);
  React.useEffect(() => {
    void hydrate();
  }, [hydrate]);
  // Stable identity so AnimatedSplash's effect doesn't restart its animations on
  // every root re-render.
  const onSplashFinish = React.useCallback(() => setAnimDone(true), []);
  // The device's copy of the theme is read before the splash goes, so the first
  // screen already renders in the driver's theme (no flash of Default).
  const themeLoaded = useUiTheme((s) => s.loaded);
  const loadTheme = useUiTheme((s) => s.load);
  React.useEffect(() => {
    void loadTheme();
  }, [loadTheme]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <ToastProvider>
              <ConfirmProvider>
                <StatusBar style="light" />
                <Screens>{fontsReady ? <RootNavigator /> : null}</Screens>
                <PortalHost />
              </ConfirmProvider>
            </ToastProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
      {animDone && fontsReady && themeLoaded ? null : <AnimatedSplash onFinish={onSplashFinish} />}
    </GestureHandlerRootView>
  );
}
