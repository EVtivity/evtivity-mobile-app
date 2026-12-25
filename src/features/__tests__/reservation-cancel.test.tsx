// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Cancelling on the Reservations screen: what the driver reads about money
// before and after, with the real dialog, hooks and texts. Only the API and the
// place where a message shows are stand-ins.

const mockGet = jest.fn();
const mockGetData = jest.fn();
const mockDel = jest.fn();
const mockMessages: string[] = [];

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    getData: (...args: unknown[]) => mockGetData(...args),
    del: (...args: unknown[]) => mockDel(...args),
  },
}));
// The payment SDKs of the barrel need their native part.
const mockCards: { current: unknown[] } = { current: [] };
jest.mock('@/features/payments', () => ({
  usePaymentMethods: () => ({ data: mockCards.current }),
}));
jest.mock('@/lib/auth', () => {
  const { create } = jest.requireActual<typeof import('zustand')>('zustand');
  return { useAuth: create(() => ({ status: 'authenticated', locked: false })) };
});
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/components/AppHeader', () => ({ AppHeader: () => null }));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui/Button', () => ({
  Button:
    jest.requireActual<typeof import('@/test-utils/ui-mock')>('@/test-utils/ui-mock').uiMock.Button,
}));
jest.mock('@/components/ui', () => {
  const { uiMock } =
    jest.requireActual<typeof import('@/test-utils/ui-mock')>('@/test-utils/ui-mock');
  const dialog = jest.requireActual<typeof import('@/components/ui/ConfirmDialog')>(
    '@/components/ui/ConfirmDialog',
  );
  const { apiErrorMessage } = jest.requireActual<typeof import('@/lib/api')>('@/lib/api');
  const i18next = jest.requireActual<typeof import('i18next')>('i18next');
  return {
    ...uiMock,
    useConfirm: dialog.useConfirm,
    useToast: () => ({ show: (text: string) => mockMessages.push(text) }),
    useApiErrorToast: () => (err: unknown) =>
      mockMessages.push(apiErrorMessage(err, i18next.t.bind(i18next) as never)),
  };
});

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfirmProvider } from '@/components/ui/ConfirmDialog';
import type { ReservationItem } from '@/features/reservations';
import { ApiError } from '@/lib/api';
import { LOOKUP_INTERVAL_MS, LOOKUP_MS } from '@/lib/lost-answer';
import { initTestI18n } from '@/test-utils/i18n';
import ReservationsScreen from '../../../app/(tabs)/reservations/index';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const soon = new Date(NOW + 30 * 60_000).toISOString();
const later = new Date(NOW + 5 * 3_600_000).toISOString();
const FEE = { grossCents: 758, taxRate: 0.0825 };
const lost = new ApiError(0, { code: 'NETWORK_ERROR' });
const CARD = { id: 1, cardBrand: 'visa', cardLast4: '4242', isDefault: true };

let features: unknown;
/** What the reservation reads after the cancel, or that the server cannot be asked. */
let detail: () => Promise<unknown>;
/** What the server reads when the driver taps, before the question. */
let fresh: unknown;

const reservation = (over: Partial<ReservationItem>): ReservationItem => ({
  id: 'rsv_1',
  reservationId: 1,
  stationOcppId: 'CS-1',
  status: 'scheduled',
  startsAt: soon,
  expiresAt: later,
  createdAt: new Date(NOW).toISOString(),
  ...over,
});
const charge = (over: object): object => ({
  id: 1,
  reservationId: 'rsv_1',
  type: 'cancellation',
  status: 'charged',
  amountCents: 758,
  refundedCents: 0,
  currency: 'USD',
  chargedAt: soon,
  stationName: null,
  siteName: null,
  ...over,
});

beforeAll(initTestI18n);
beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  jest.clearAllMocks();
  mockMessages.length = 0;
  mockCards.current = [CARD];
  features = {
    currency: 'USD',
    reservationCancellationFeeCents: 700,
    reservationCancellationWindowMinutes: 60,
  };
  detail = () => Promise.reject(lost);
  fresh = null;
  mockDel.mockResolvedValue({ status: 'cancelled', cancellationFeeChargedCents: 0 });
  mockGet.mockImplementation((path: string) => {
    if (path === '/v1/portal/features') {
      return features != null ? Promise.resolve(features) : new Promise(() => undefined);
    }
    if (path === '/v1/portal/reservations/rsv_1') {
      if (fresh == null) return detail();
      const now = fresh;
      fresh = null;
      return Promise.resolve(now);
    }
    throw new Error(path);
  });
});
afterEach(() => jest.useRealTimers());

const wait = (ms: number): Promise<void> => act(() => jest.advanceTimersByTimeAsync(ms));

/** Opens the screen and taps the cancel button of the reservation. */
async function ask(over: Partial<ReservationItem>): Promise<void> {
  mockGetData.mockResolvedValue([reservation(over)]);
  fresh ??= reservation(over);
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfirmProvider>
        <ReservationsScreen />
      </ConfirmProvider>
    </QueryClientProvider>,
  );
  await wait(1);
  await fireEvent.press(screen.getByText('Cancel the Reservation'));
  await wait(1);
}

/** Says yes in the dialog. */
async function confirm(): Promise<void> {
  const [, inDialog] = screen.getAllByText('Cancel the Reservation');
  await fireEvent.press(inDialog as never);
  await wait(1);
}

it('names the fee with its tax and the credit card before, and the charge after', async () => {
  mockDel.mockResolvedValue({ status: 'cancelled', cancellationFeeChargedCents: 758 });
  await ask({ cancellationFee: FEE });
  expect(
    screen.getByText(
      'A cancellation fee of $7.58 incl. 8.25% tax will be charged to Visa •••• 4242.',
    ),
  ).toBeTruthy();
  await confirm();
  expect(mockDel).toHaveBeenCalledWith('/v1/portal/reservations/rsv_1');
  expect(mockMessages).toEqual(['Reservation cancelled. $7.58 was charged.']);
  expect(screen.queryByText('Cancel This Reservation?')).toBeNull();
});

it('names the default payment method when the credit card is not known', async () => {
  mockCards.current = [];
  await ask({ cancellationFee: FEE });
  expect(
    screen.getByText(
      'A cancellation fee of $7.58 incl. 8.25% tax will be charged to your default payment method.',
    ),
  ).toBeTruthy();
});

it.each([
  ['before the window', { cancellationFee: FEE, startsAt: later }],
  ['without a fee', { cancellationFee: null }],
])('says that it is free %s', async (_name, over) => {
  await ask(over);
  expect(screen.getByText('Cancelling is free.')).toBeTruthy();
  await confirm();
  expect(mockMessages).toEqual(['Reservation cancelled']);
});

it('claims no amount of an older server, which names the setting without tax', async () => {
  mockDel.mockResolvedValue(undefined);
  await ask({});
  expect(
    screen.getByText('A cancellation fee is charged to your default payment method.'),
  ).toBeTruthy();
  await confirm();
  expect(mockMessages).toEqual(['Reservation cancelled']);
});

it('asks nothing while the server cannot say what the cancel costs', async () => {
  mockGet.mockRejectedValue(lost);
  await ask({ cancellationFee: FEE });
  expect(screen.queryByText('Cancel This Reservation?')).toBeNull();
  expect(mockMessages).toEqual(['Cannot reach the server. Check your connection.']);
  expect(mockDel).not.toHaveBeenCalled();
});

describe('a server that says what the cancel costs now', () => {
  const NOW_FEE = { ...FEE, currency: 'USD' };
  const FREE = { grossCents: 0, taxRate: 0, currency: 'USD' };
  const feeQuestion =
    'A cancellation fee of $7.58 incl. 8.25% tax will be charged to Visa •••• 4242.';

  it('is believed over the setting the app still holds', async () => {
    // The app read "no time limit" before the operator set one.
    features = { currency: 'USD', reservationCancellationWindowMinutes: 0 };
    mockDel.mockResolvedValue({ status: 'cancelled', cancellationFeeChargedCents: 758 });
    fresh = reservation({ cancellationFee: FEE, cancellationFeeNow: NOW_FEE });
    await ask({ cancellationFee: FEE, cancellationFeeNow: FREE });
    expect(screen.getByText(feeQuestion)).toBeTruthy();
    await confirm();
    expect(mockDel).toHaveBeenCalledWith('/v1/portal/reservations/rsv_1?agreedFeeCents=758');
    expect(mockMessages).toEqual(['Reservation cancelled. $7.58 was charged.']);
  });

  it('asks again with the new amount when it changed before the cancel arrived', async () => {
    mockDel
      .mockRejectedValueOnce(
        new ApiError(409, { code: 'RESERVATION_CANCEL_FEE_CHANGED', details: NOW_FEE }),
      )
      .mockResolvedValue({ status: 'cancelled', cancellationFeeChargedCents: 758 });
    await ask({ cancellationFee: FEE, cancellationFeeNow: FREE });
    expect(screen.getByText('Cancelling is free.')).toBeTruthy();
    await confirm();
    expect(mockDel).toHaveBeenLastCalledWith('/v1/portal/reservations/rsv_1?agreedFeeCents=0');
    expect(mockMessages).toEqual([]);
    expect(screen.getByText(`The amount has changed since. ${feeQuestion}`)).toBeTruthy();
    await confirm();
    expect(mockDel).toHaveBeenLastCalledWith('/v1/portal/reservations/rsv_1?agreedFeeCents=758');
    expect(mockMessages).toEqual(['Reservation cancelled. $7.58 was charged.']);
  });

  it('cancels nothing when the driver does not agree to the new amount', async () => {
    mockDel.mockRejectedValue(
      new ApiError(409, { code: 'RESERVATION_CANCEL_FEE_CHANGED', details: NOW_FEE }),
    );
    await ask({ cancellationFee: FEE, cancellationFeeNow: FREE });
    await confirm();
    await fireEvent.press(screen.getByText('Keep the Reservation'));
    expect(mockDel).toHaveBeenCalledTimes(1);
    expect(mockMessages).toEqual([]);
  });

  it('asks nothing for a reservation that is over meanwhile', async () => {
    fresh = reservation({ status: 'expired', cancellationFeeNow: null });
    await ask({ cancellationFeeNow: FREE });
    expect(screen.queryByText('Cancel This Reservation?')).toBeNull();
    expect(mockMessages).toEqual(['This reservation is no longer active.']);
  });
});

it('says that a fee is still open when the credit card could not be charged', async () => {
  mockDel.mockResolvedValue({ cancellationFeeChargedCents: 0, feeChargeFailed: true });
  await ask({ cancellationFee: FEE });
  await confirm();
  expect(mockMessages).toEqual([
    'Reservation cancelled. The cancellation fee could not be charged and is still open.',
  ]);
});

it('keeps the reservation when the driver says so', async () => {
  await ask({ cancellationFee: FEE });
  await fireEvent.press(screen.getByText('Keep the Reservation'));
  expect(mockDel).not.toHaveBeenCalled();
  expect(mockMessages).toEqual([]);
});

const CHECKING =
  'The connection was interrupted. The app is finding out what happened to your reservation.';

it.each([
  ['charged', charge({}), 'Reservation cancelled. $7.58 was charged.'],
  [
    'still being charged',
    charge({ status: 'pending', amountCents: 0 }),
    'Reservation cancelled. The cancellation fee is being charged.',
  ],
  [
    'not charged',
    charge({ status: 'failed', amountCents: 0 }),
    'Reservation cancelled. The cancellation fee could not be charged and is still open.',
  ],
  ['not known', undefined, 'Reservation cancelled'],
])('finds the cancel of a lost answer, the fee %s', async (_name, fee, text) => {
  mockDel.mockRejectedValue(lost);
  await ask({ cancellationFee: FEE });
  await confirm();
  expect(mockMessages).toEqual([CHECKING]);
  // Not reachable at first, then the reservation tells.
  await wait(LOOKUP_INTERVAL_MS);
  detail = async () => ({ status: 'cancelled', charges: fee != null ? [fee] : [] });
  await wait(LOOKUP_INTERVAL_MS);
  expect(mockMessages).toEqual([CHECKING, text]);
  expect(mockDel).toHaveBeenCalledTimes(1);
  // The list is read again after a lost answer too.
  expect(mockGetData.mock.calls.length).toBeGreaterThan(1);
});

it.each([
  [
    'cannot be asked',
    () => Promise.reject(lost),
    'The app could not find out whether the reservation was cancelled. Look at it again once you are online.',
  ],
  [
    'still shows it open',
    async () => ({ status: 'scheduled' }),
    'The reservation is still open, so it was probably not cancelled.',
  ],
  [
    'shows that it was used',
    async () => ({ status: 'used' }),
    'This reservation is no longer active.',
  ],
])('says only what is known when the server %s', async (_name, reply, text) => {
  mockDel.mockRejectedValue(lost);
  detail = reply;
  await ask({ cancellationFee: FEE });
  await confirm();
  await wait(LOOKUP_MS + LOOKUP_INTERVAL_MS);
  expect(mockMessages).toEqual([CHECKING, text]);
});

it('names the charge when a second cancel is refused because the first had worked', async () => {
  mockDel.mockRejectedValue(new ApiError(400, { code: 'RESERVATION_NOT_ACTIVE' }));
  detail = async () => ({ status: 'cancelled', charges: [charge({})] });
  await ask({ cancellationFee: FEE });
  await confirm();
  expect(mockMessages).toEqual(['Reservation cancelled. $7.58 was charged.']);
});

it('says why the server refused', async () => {
  mockDel.mockRejectedValue(new ApiError(400, { code: 'RESERVATION_NOT_ACTIVE' }));
  await ask({ cancellationFee: FEE });
  await confirm();
  expect(mockMessages).toEqual(['This reservation is no longer active.']);
});

it('says whose clock the times are on when the site has another one', async () => {
  await ask({ siteTimezone: 'Asia/Kolkata' });
  expect(screen.getByText('Times are local time in Kolkata')).toBeTruthy();
});
