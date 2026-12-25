// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// From a scanned charger through the sign-in and on to that charger, on the real router with
// the real QR link screen: the screen below the sign-in stays mounted, as on the phone.

import type { create as Create } from 'zustand';

type Auth = { status: string; ready: boolean };
jest.mock('@/lib/auth', () => {
  const { create } = jest.requireActual<{ create: typeof Create }>('zustand');
  return { useAuth: create(() => ({ status: 'unauthenticated', ready: true })) };
});
jest.mock('@/lib/config', () => ({
  BRAND: { name: 'Acme Charge', linkDomains: ['portal.acme.com'] },
}));
jest.mock('@/features/app-info', () => ({
  useBranding: () => ({ data: { portalUrl: 'https://portal.acme.com' }, isPending: false }),
  useRegistrationStatus: () => ({ state: 'open', retry: jest.fn() }),
}));
jest.mock('@/features/charge', () => ({ useGuestPricing: () => ({ data: undefined }) }));
jest.mock('@/features/price-display', () => ({ usePriceDisplay: () => 'gross' }));
jest.mock('@/components/PricingCard', () => ({ PricingCard: () => null }));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui', () => require('@/test-utils/ui-mock').uiMock);

import React from 'react';
import { Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { useAuth } from '@/lib/auth';
import { useQrLinkStore } from '@/lib/qr-link-store';
import { QR_LINK_TTL_MS } from '@/lib/qr-link';
import { useEntryRoute } from '@/features/entry-route';
import { initTestI18n } from '@/test-utils/i18n';
import { FIRST_RENDER_TIMEOUT_MS } from '@/test-utils/timeouts';
import QrLinkScreen from '../../../app/qr-link';

const LINK = 'https://portal.acme.com/charge/CS-1000/2';
const store = useAuth as unknown as {
  (select: (s: Auth) => boolean): boolean;
  setState: (s: Partial<Auth>) => void;
};

function Layout(): React.JSX.Element {
  const ready = store((s) => s.ready);
  useEntryRoute(ready);
  // A gate takes the place of every screen, as the legal and the email step do.
  return ready ? <Stack /> : <Text>gate</Text>;
}
function Station(): React.JSX.Element {
  const { stationId, evseId } = useLocalSearchParams<{ stationId: string; evseId: string }>();
  return <Text>{`station ${stationId} port ${evseId}`}</Text>;
}
const named = (name: string) =>
  function Named(): React.JSX.Element {
    return <Text>{name}</Text>;
  };

async function start(initialUrl: string): Promise<void> {
  await renderRouter(
    {
      _layout: Layout,
      '(auth)/_layout': () => <Stack />,
      '(auth)/login': named('login'),
      '(tabs)/_layout': () => <Stack />,
      '(tabs)/index': named('home'),
      '(tabs)/charge/[stationId]': Station,
      'qr-link': QrLinkScreen,
    },
    { initialUrl },
  );
}
const set = (state: Partial<Auth>): Promise<void> => act(async () => store.setState(state));
const scan = (at = Date.now()): void => useQrLinkStore.getState().receive(LINK, at);

beforeAll(initTestI18n, FIRST_RENDER_TIMEOUT_MS);
beforeEach(() => {
  store.setState({ status: 'unauthenticated', ready: true });
  useQrLinkStore.setState({ pending: null, checked: null });
});

it('goes on to the scanned charger after Sign In to Charge', async () => {
  await start(`/qr-link?url=${encodeURIComponent(LINK)}`);
  await fireEvent.press(screen.getByTestId('qr-link-sign-in'));
  expect(screen.getByText('login')).toBeTruthy();
  await set({ status: 'authenticated' });
  expect(screen.getByText('station CS-1000 port 2')).toBeTruthy();
  expect(useQrLinkStore.getState().pending).toBeNull();
});

it('goes on to it once a legal document or the email address is confirmed', async () => {
  await start(`/qr-link?url=${encodeURIComponent(LINK)}`);
  await fireEvent.press(screen.getByTestId('qr-link-sign-in'));
  await set({ status: 'authenticated', ready: false });
  expect(screen.getByText('gate')).toBeTruthy();
  await set({ ready: true });
  expect(screen.getByText('station CS-1000 port 2')).toBeTruthy();
});

it('opens a link that arrived while the app was locked', async () => {
  store.setState({ status: 'authenticated', ready: false });
  scan();
  await start('/');
  await set({ ready: true });
  expect(screen.getByText('station CS-1000 port 2')).toBeTruthy();
});

it.each([
  ['without a link', undefined],
  ['with a link that is too old', Date.now() - QR_LINK_TTL_MS - 1000],
])('goes Home after the sign-in %s', async (_name, scannedAt) => {
  if (scannedAt != null) scan(scannedAt);
  await start('/');
  expect(screen.getByText('login')).toBeTruthy();
  await set({ status: 'authenticated' });
  expect(screen.getByText('home')).toBeTruthy();
});

it('sends a signed-out driver to the sign-in', async () => {
  store.setState({ status: 'authenticated' });
  await start('/');
  expect(screen.getByText('home')).toBeTruthy();
  await set({ status: 'unauthenticated' });
  expect(screen.getByText('login')).toBeTruthy();
});
