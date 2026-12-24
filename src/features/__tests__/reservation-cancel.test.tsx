// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// What the cancel dialog and the message afterwards say about money.

const mockConfirm = jest.fn();
const mockToast = jest.fn();
const mockApiError = jest.fn();
const mockCancel = jest.fn();
const mockFeatures: { current: unknown } = { current: null };
const mockCards: { current: unknown[] } = { current: [] };

jest.mock('@/components/ui', () => ({
  useConfirm: () => mockConfirm,
  useToast: () => ({ show: mockToast }),
  useApiErrorToast: () => mockApiError,
}));
jest.mock('@/features/app-info', () => ({ useFeatures: () => ({ data: mockFeatures.current }) }));
jest.mock('@/features/payments', () => ({
  usePaymentMethods: () => ({ data: mockCards.current }),
}));
jest.mock('@/features/reservations', () => ({
  useCancelReservation: () => ({ mutateAsync: mockCancel }),
}));

import { act, renderHook } from '@testing-library/react-native';
import { useReservationCancel } from '@/features/useReservationCancel';
import type { ReservationItem } from '@/features/reservations';
import { initTestI18n } from '@/test-utils/i18n';

const soon = new Date(Date.now() + 30 * 60_000).toISOString();
const later = new Date(Date.now() + 5 * 3_600_000).toISOString();
const FEE = { grossCents: 758, taxRate: 0.0825 };
const reservation = (over: Partial<ReservationItem>): ReservationItem => ({
  id: 'rsv_1',
  reservationId: 1,
  stationOcppId: 'CS-1',
  status: 'scheduled',
  startsAt: soon,
  expiresAt: later,
  createdAt: new Date().toISOString(),
  ...over,
});

beforeAll(initTestI18n);
beforeEach(() => {
  jest.clearAllMocks();
  mockConfirm.mockResolvedValue(true);
  mockCancel.mockResolvedValue({ cancellationFeeChargedCents: 0 });
  mockCards.current = [{ id: 1, cardBrand: 'visa', cardLast4: '4242', isDefault: true }];
  mockFeatures.current = {
    currency: 'USD',
    reservationCancellationFeeCents: 700,
    reservationCancellationWindowMinutes: 60,
  };
});

async function cancel(over: Partial<ReservationItem>): Promise<boolean> {
  const { result } = await renderHook(() => useReservationCancel());
  let done = false;
  await act(async () => {
    done = await result.current.cancel(reservation(over));
  });
  return done;
}
const dialog = (): { message: string; cancelText: string } =>
  mockConfirm.mock.calls[0]?.[0] as { message: string; cancelText: string };

it('names the fee with its tax and the credit card before, and the charge after', async () => {
  mockCancel.mockResolvedValue({ cancellationFeeChargedCents: 758 });
  await expect(cancel({ cancellationFee: FEE })).resolves.toBe(true);
  expect(dialog()).toMatchObject({
    message: 'A cancellation fee of $7.58 incl. 8.25% tax will be charged to Visa •••• 4242.',
    cancelText: 'Keep the Reservation',
  });
  expect(mockToast).toHaveBeenCalledWith('Reservation cancelled. $7.58 was charged.', 'success');
});

it('names the default payment method when the credit card is not known', async () => {
  mockCards.current = [];
  await cancel({ cancellationFee: FEE });
  expect(dialog().message).toBe(
    'A cancellation fee of $7.58 incl. 8.25% tax will be charged to your default payment method.',
  );
});

it.each([
  ['before the window', { cancellationFee: FEE, startsAt: later }],
  ['without a fee', { cancellationFee: null }],
])('says that it is free %s', async (_name, over) => {
  await cancel(over);
  expect(dialog().message).toBe('Cancelling is free.');
  expect(mockToast).toHaveBeenCalledWith('Reservation cancelled', 'success');
});

it('claims no amount of an older server, which names the setting without tax', async () => {
  mockCancel.mockResolvedValue(undefined);
  await cancel({});
  expect(dialog().message).toBe('A cancellation fee is charged to your default payment method.');
  mockConfirm.mockClear();
  await cancel({ startsAt: later });
  expect(dialog().message).toBe('This reservation will be cancelled.');
});

it('says that the costs are not known while they are not', async () => {
  mockFeatures.current = undefined;
  await cancel({ cancellationFee: FEE });
  expect(dialog().message).toBe('The costs of this reservation could not be loaded.');
});

it('says that a fee is still open when the credit card could not be charged', async () => {
  mockCancel.mockResolvedValue({ cancellationFeeChargedCents: 0, feeChargeFailed: true });
  await cancel({ cancellationFee: FEE });
  expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('still open'), 'error');
});

it('keeps the reservation when the driver says so or the server refuses', async () => {
  mockConfirm.mockResolvedValueOnce(false);
  await expect(cancel({})).resolves.toBe(false);
  expect(mockCancel).not.toHaveBeenCalled();
  mockCancel.mockRejectedValue(new Error('refused'));
  await expect(cancel({})).resolves.toBe(false);
  expect(mockApiError).toHaveBeenCalled();
});
