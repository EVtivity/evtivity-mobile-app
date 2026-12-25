// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as WebBrowser from 'expo-web-browser';
import { Text, Button, Card, Screen, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { BRAND } from '@/lib/config';
import { useBranding, useRegistrationStatus } from '@/features/app-info';
import { useGuestPricing } from '@/features/charge';
import { usePriceDisplay } from '@/features/price-display';
import { PricingCard } from '@/components/PricingCard';
import { checkQrLink } from '@/features/qr-link';
import {
  allowedHosts,
  guestBrowserUrl,
  parseChargerLink,
  qrLinkStep,
  shouldCheck,
  stationParams,
  type QrLinkInput,
} from '@/lib/qr-link';
import { useQrLinkStore } from '@/lib/qr-link-store';
import { useScreenFocused } from '@/lib/use-screen-query';

// How often the screen re-reads the clock, so an old link turns to "expired"
// while the screen stays open.
const CLOCK_TICK_MS = 15_000;

/**
 * Opens a charger link: a station's dynamic QR code or its static charger
 * link, from a camera scan (Universal Link, App Link) or the in-app scanner.
 * Every decision comes from `qrLinkStep`. The screen never starts charging:
 * a signed-in driver goes to the station screen and taps Start there; a
 * signed-out driver signs in or pays as a guest in the browser.
 */
export default function QrLinkScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ url?: string }>();
  const receive = useQrLinkStore((s) => s.receive);
  const setCheck = useQrLinkStore((s) => s.setCheck);
  const clear = useQrLinkStore((s) => s.clear);
  const setChecked = useQrLinkStore((s) => s.setChecked);
  const pending = useQrLinkStore((s) => s.pending);
  const auth = useAuth((s) => s.status);
  const branding = useBranding();
  const registration = useRegistrationStatus();
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    if (params.url != null && params.url !== '') receive(params.url, Date.now());
  }, [params.url, receive]);

  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, []);

  const link = React.useMemo(
    () => (pending != null ? parseChargerLink(pending.url) : null),
    [pending],
  );
  const allowed = React.useMemo(
    () => allowedHosts(BRAND.linkDomains ?? [], branding.data?.portalUrl),
    [branding.data?.portalUrl],
  );
  const input: QrLinkInput = {
    link,
    allowed,
    receivedAt: pending?.receivedAt ?? 0,
    now: Math.max(now, pending?.receivedAt ?? 0),
    check: pending?.check ?? { status: 'idle' },
    auth,
  };
  // The portal host of the CSMS may still be loading: wait for it before
  // calling a host outside the brand's link domains another network.
  const hostPending =
    link != null && !allowed.includes(link.host) && branding.isPending && pending != null;
  const step = pending == null || hostPending ? 'checking' : qrLinkStep(input);
  // Known before the driver signs in or pays as a guest.
  const guestPricing = useGuestPricing(
    step === 'sign_in_or_guest' ? (link?.stationId ?? null) : null,
    link?.evseId != null ? Number(link.evseId) : null,
  );
  const priceDisplay = usePriceDisplay();
  const check = shouldCheck(input) && !hostPending;
  const url = pending?.url;

  // One code check per link: the store marks it pending before the call.
  React.useEffect(() => {
    if (!check || url == null) return;
    setCheck(url, { status: 'pending' });
    void checkQrLink(url).then((result) => setCheck(url, result));
  }, [check, url, setCheck]);

  // Below the sign-in this screen is still mounted: it goes on once it is in front again.
  const focused = useScreenFocused();
  React.useEffect(() => {
    if (!focused || step !== 'go_to_station' || link == null) return;
    // Only a code the CSMS called valid reaches the station screen as checked,
    // through the memory store, never through route params.
    const result = pending?.check;
    if (link.kind === 'dynamic' && result?.status === 'valid') {
      setChecked({
        stationId: result.stationId,
        evseId: String(result.evseId),
        limits: link.limits,
        checkedAt: Date.now(),
      });
    }
    clear();
    router.replace({ pathname: '/charge/[stationId]', params: stationParams(link) });
  }, [focused, step, link, pending?.check, setChecked, clear, router]);

  const scanAgain = (): void => {
    clear();
    router.replace('/charge/scan');
  };
  // Another network's charger: its own URL in the browser.
  const openInBrowser = (): void => {
    if (link == null) return;
    void WebBrowser.openBrowserAsync(link.url);
  };
  // The guest checkout of this operator's portal: the same page on the
  // portal's browser-only path, so the browser does not hand the link back to
  // the app. The browser runs its own code check; nothing the app received
  // from the CSMS goes with it.
  const guestUrl = link != null ? guestBrowserUrl(link, branding.data?.portalUrl) : null;
  const payAsGuest = (): void => {
    if (guestUrl == null) return;
    void WebBrowser.openBrowserAsync(guestUrl);
  };

  if (step === 'checking' || step === 'go_to_station') {
    return (
      <Screen edges={['top', 'bottom']} className="justify-center">
        <Card className="items-center gap-4">
          <Spinner />
          <Text className="text-center text-sm text-muted-foreground">
            {t('charge.qrLink.checking')}
          </Text>
        </Card>
      </Screen>
    );
  }

  const prices =
    step === 'sign_in_or_guest' && guestPricing.data != null && priceDisplay != null ? (
      <PricingCard pricing={guestPricing.data} priceDisplay={priceDisplay} />
    ) : null;

  const label =
    link == null
      ? null
      : link.evseId != null
        ? t('charge.qrLink.chargerLabel', { station: link.stationId, evse: String(link.evseId) })
        : t('charge.qrLink.chargerLabelStation', { station: link.stationId });

  const body = ((): { title: string; text: string; actions: React.ReactNode } => {
    switch (step) {
      case 'blocked_host':
        return {
          title: t('charge.qrLink.otherNetworkTitle'),
          text: t('charge.qrLink.otherNetworkBody', { app: BRAND.name }),
          actions: (
            <Button
              testID="qr-link-open-browser"
              title={t('charge.qrLink.openInBrowser')}
              onPress={openInBrowser}
            />
          ),
        };
      case 'expired':
        return {
          title: t('charge.qrLink.expiredTitle'),
          text: t('charge.qrLink.expiredBody'),
          actions: <Button title={t('charge.qrLink.scanAgain')} onPress={scanAgain} />,
        };
      case 'offline':
        return {
          title: t('charge.qrLink.offlineTitle'),
          text: t('charge.qrLink.offlineBody'),
          actions: (
            <Button
              testID="qr-link-retry"
              title={t('charge.qrLink.retry')}
              onPress={() => {
                if (url != null) setCheck(url, { status: 'idle' });
              }}
            />
          ),
        };
      case 'sign_in_or_guest':
        return {
          title: label ?? '',
          text: t('charge.qrLink.signInBody'),
          actions: (
            <>
              <Button
                testID="qr-link-sign-in"
                title={
                  registration.state === 'closed'
                    ? t('charge.qrLink.signIn')
                    : t('charge.qrLink.signInToCharge')
                }
                onPress={() => router.push('/(auth)/login')}
              />
              {guestUrl != null ? (
                <Button
                  testID="qr-link-guest"
                  variant="outline"
                  title={t('charge.qrLink.payAsGuest')}
                  onPress={payAsGuest}
                />
              ) : null}
            </>
          ),
        };
      default:
        // malformed, invalid: stop (C25.FR.08), only a new scan goes on.
        return {
          title: t('charge.qrLink.invalidTitle'),
          text: t('charge.qrLink.invalidBody'),
          actions: <Button title={t('charge.qrLink.scanAgain')} onPress={scanAgain} />,
        };
    }
  })();

  return (
    <Screen scroll edges={['top', 'bottom']} className="grow justify-center">
      {prices}
      <Card testID={`qr-link-${step}`} className="items-center gap-4">
        <Text variant="h3" className="text-center">
          {body.title}
        </Text>
        <Text className="text-center text-sm text-muted-foreground">{body.text}</Text>
        <View className="w-full gap-3">
          {body.actions}
          <Button
            variant="ghost"
            title={t('common.close')}
            onPress={() => {
              clear();
              router.replace(auth === 'authenticated' ? '/(tabs)' : '/(auth)/login');
            }}
          />
        </View>
      </Card>
    </Screen>
  );
}
