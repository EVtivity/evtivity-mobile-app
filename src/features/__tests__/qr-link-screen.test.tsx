// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The QR link screen (app/qr-link.tsx): a charger link from a camera scan or
// the in-app scanner. A dynamic QR code is checked once through POST
// /v1/portal/guest/qr/validate; a signed-in driver then goes to the station
// screen (never a start), a signed-out driver chooses sign-in or the guest
// checkout in the browser; an invalid code, another network's host and an
// old link stop before any start, and another host never reaches the API.

const mockPost = jest.fn();
const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockOpenBrowser = jest.fn();
let mockAuth: 'authenticated' | 'unauthenticated' | 'loading' = 'authenticated';
let mockParams: { url?: string } = {};
let mockPortalUrl: string | undefined = 'https://portal.acme.com';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: { post: (...args: unknown[]) => mockPost(...args) },
}));
jest.mock('@/lib/auth', () => ({
  useAuth: (select: (s: Record<string, unknown>) => unknown) => select({ status: mockAuth }),
}));
jest.mock('@/lib/config', () => ({
  BRAND: { name: 'Acme Charge', linkDomains: ['portal.acme.com'] },
}));
jest.mock('@/features/app-info', () => ({
  useBranding: () => ({ data: { portalUrl: mockPortalUrl }, isPending: false }),
  useRegistrationStatus: () => ({ state: 'open', retry: jest.fn() }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mockOpenBrowser(...args),
}));
const mockPrices = jest.fn();
jest.mock('@/features/charge', () => ({
  useGuestPricing: (station: string | null, evse: number | null) => {
    mockPrices(station, evse);
    return { data: station != null ? { currency: 'EUR' } : undefined };
  },
}));
jest.mock('@/features/price-display', () => ({ usePriceDisplay: () => 'gross' }));
jest.mock('@/components/PricingCard', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { PricingCard: () => <Text testID="pricing">prices</Text> };
});
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui', () => require('@/test-utils/ui-mock').uiMock);

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { initTestI18n } from '@/test-utils/i18n';
import { ApiError } from '@/lib/api';
import { useQrLinkStore } from '@/lib/qr-link-store';
import { QR_LINK_TTL_MS } from '@/lib/qr-link';
import QrLinkScreen from '../../../app/qr-link';

const QR = 'https://portal.acme.com/qr/CS-1000/2/aHicux89/v1?maxenergy=20000';
const VALID = { valid: true, stationId: 'CS-1000', evseId: 2, qrToken: 'v1.secret' };

beforeAll(async () => {
  await initTestI18n();
});

beforeEach(() => {
  jest.clearAllMocks();
  useQrLinkStore.setState({ pending: null, checked: null });
  mockAuth = 'authenticated';
  mockPortalUrl = 'https://portal.acme.com';
  mockParams = { url: QR };
});

describe('QR link screen', () => {
  it('checks the code once and opens the station screen with the connector and limits', async () => {
    mockPost.mockResolvedValue(VALID);
    const view = await render(<QrLinkScreen />);
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith({
        pathname: '/charge/[stationId]',
        params: { stationId: 'CS-1000', evseId: '2' },
      }),
    );
    // The checked code goes to the station screen through the memory store only.
    expect(useQrLinkStore.getState().checked).toMatchObject({
      stationId: 'CS-1000',
      evseId: '2',
      limits: { maxEnergyWh: 20000 },
    });
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith(
      '/v1/portal/guest/qr/validate',
      { url: QR },
      { auth: false },
    );
    await view.rerender(<QrLinkScreen />);
    expect(mockPost).toHaveBeenCalledTimes(1);
    // Nothing is left behind, the scan token included.
    expect(useQrLinkStore.getState().pending).toBeNull();
  });

  it('shows sign-in and the browser guest checkout to a signed-out driver, without the token', async () => {
    mockAuth = 'unauthenticated';
    mockPost.mockResolvedValue(VALID);
    await render(<QrLinkScreen />);
    await screen.findByTestId('qr-link-sign_in_or_guest');
    // The prices of the scanned port, before the driver decides.
    expect(mockPrices).toHaveBeenLastCalledWith('CS-1000', 2);
    expect(screen.getByTestId('pricing')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('qr-link-guest'));
    expect(mockOpenBrowser).toHaveBeenCalledWith(
      'https://portal.acme.com/web/qr/CS-1000/2/aHicux89/v1?maxenergy=20000',
    );
    expect(JSON.stringify(mockOpenBrowser.mock.calls)).not.toContain('v1.secret');
    await fireEvent.press(screen.getByTestId('qr-link-sign-in'));
    expect(mockPush).toHaveBeenCalledWith('/(auth)/login');
    // The checked result stays for after the sign-in.
    expect(useQrLinkStore.getState().pending?.check).toEqual({
      status: 'valid',
      stationId: 'CS-1000',
      evseId: 2,
    });
  });

  it('stops on an invalid code with only a new scan', async () => {
    mockPost.mockResolvedValue({ valid: false, reason: 'invalid_totp' });
    await render(<QrLinkScreen />);
    await screen.findByTestId('qr-link-invalid');
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.queryByTestId('qr-link-guest')).toBeNull();
    await fireEvent.press(screen.getByText('Scan Again'));
    expect(mockReplace).toHaveBeenCalledWith('/charge/scan');
  });

  it('offers a retry when the server cannot be reached and checks again', async () => {
    mockPost.mockRejectedValueOnce(new ApiError(0, null)).mockResolvedValueOnce(VALID);
    await render(<QrLinkScreen />);
    await screen.findByTestId('qr-link-offline');
    await fireEvent.press(screen.getByTestId('qr-link-retry'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it('never sends another network host to the API and offers the browser', async () => {
    mockParams = { url: 'https://other.net/qr/CS-1/1/abc/v1' };
    await render(<QrLinkScreen />);
    await screen.findByTestId('qr-link-blocked_host');
    expect(mockPost).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('qr-link-open-browser'));
    expect(mockOpenBrowser).toHaveBeenCalledWith('https://other.net/qr/CS-1/1/abc/v1');
  });

  it('accepts the portal host the CSMS reports (a LAN portal) for the scanner', async () => {
    mockPortalUrl = 'http://192.168.1.5:7101';
    mockParams = { url: 'http://192.168.1.5:7101/qr/CS-1000/2/abc/v1' };
    mockPost.mockResolvedValue(VALID);
    await render(<QrLinkScreen />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
  });

  it('offers the guest checkout over http only on the LAN portal host', async () => {
    mockAuth = 'unauthenticated';
    mockPortalUrl = 'http://192.168.1.5:7101';
    mockParams = { url: 'http://192.168.1.5:7101/charge/CS-1/1' };
    await render(<QrLinkScreen />);
    await screen.findByTestId('qr-link-sign_in_or_guest');
    await fireEvent.press(screen.getByTestId('qr-link-guest'));
    expect(mockOpenBrowser).toHaveBeenCalledWith('http://192.168.1.5:7101/web/charge/CS-1/1');
  });

  it('hides the guest checkout for a plain http link on another allowed host', async () => {
    mockAuth = 'unauthenticated';
    mockParams = { url: 'http://portal.acme.com/charge/CS-1/1' };
    await render(<QrLinkScreen />);
    await screen.findByTestId('qr-link-sign_in_or_guest');
    expect(screen.queryByTestId('qr-link-guest')).toBeNull();
  });

  it('blocks a static charger link of another network host (scanner)', async () => {
    mockParams = { url: 'https://other.net/charge/CS-1/1' };
    await render(<QrLinkScreen />);
    await screen.findByTestId('qr-link-blocked_host');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('drops an old link without a check', async () => {
    mockParams = {};
    useQrLinkStore.getState().receive(QR, Date.now() - QR_LINK_TTL_MS - 1);
    await render(<QrLinkScreen />);
    await screen.findByTestId('qr-link-expired');
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('stops a malformed link', async () => {
    mockParams = { url: 'https://portal.acme.com/qr/CS-1/0/abc/v1' };
    await render(<QrLinkScreen />);
    await screen.findByTestId('qr-link-malformed');
    expect(screen.getByText('QR code not valid')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('opens a static charger link without a code check', async () => {
    mockParams = { url: 'https://portal.acme.com/charge/CS-1/3' };
    await render(<QrLinkScreen />);
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith({
        pathname: '/charge/[stationId]',
        params: { stationId: 'CS-1', evseId: '3' },
      }),
    );
    expect(mockPost).not.toHaveBeenCalled();
    // A static link is never a checked code.
    expect(useQrLinkStore.getState().checked).toBeNull();
  });
});
