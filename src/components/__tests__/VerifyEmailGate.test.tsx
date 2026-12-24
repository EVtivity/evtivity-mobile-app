// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

const mockPost = jest.fn();
const mockLoadProfile = jest.fn(async () => undefined);
const mockAuth = {
  driver: { email: 'old@example.com', pendingEmail: null as string | null },
  emailUnconfirmed: true,
  loadProfile: mockLoadProfile,
  logout: jest.fn(),
};

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: { post: (...args: unknown[]) => mockPost(...args) },
}));
jest.mock('@/lib/auth', () => {
  const useAuth = (select: (s: unknown) => unknown): unknown => select(mockAuth);
  useAuth.getState = (): unknown => mockAuth;
  return { useAuth };
});
jest.mock('@/components/AuthHeader', () => ({ AuthHeader: () => null }));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui', () => ({
  ...(jest.requireActual('@/test-utils/ui-mock') as { uiMock: object }).uiMock,
  FormSuccess: () => null,
}));

import React from 'react';
import { AppState } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { CHECK_INTERVAL_MS, VerifyEmailGate } from '@/components/VerifyEmailGate';
import { ApiError } from '@/lib/api';
import { initTestI18n } from '@/test-utils/i18n';
import { toastShow } from '@/test-utils/ui-mock';

beforeAll(initTestI18n);
beforeEach(() => {
  jest.clearAllMocks();
  mockPost.mockResolvedValue({ success: true });
  mockAuth.driver.pendingEmail = null;
  (AppState as { currentState: string }).currentState = 'active';
});

it('says where the link went, sends it again and then waits', async () => {
  await render(<VerifyEmailGate />);
  expect(screen.getByText(/old@example\.com/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('verify-email-resend'));
  expect(mockPost).toHaveBeenCalledWith('/v1/portal/auth/resend-verification', {});
  expect(await screen.findByText('Resend in 60s')).toBeTruthy();
});

it('names the wait of the server when too many emails were sent', async () => {
  mockPost.mockRejectedValue(new ApiError(429, { code: 'VERIFICATION_RESEND_LIMITED' }, 540));
  await render(<VerifyEmailGate />);
  await fireEvent.press(screen.getByTestId('verify-email-resend'));
  expect(
    await screen.findByText('Too many confirmation emails. Request another one in 9 min.'),
  ).toBeTruthy();
  expect(screen.getByText('Resend in 540s')).toBeTruthy();
});

it('opens by itself once the link was opened elsewhere', async () => {
  jest.useFakeTimers();
  await render(<VerifyEmailGate />);
  await act(() => jest.advanceTimersByTimeAsync(CHECK_INTERVAL_MS));
  expect(mockLoadProfile).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});

it('says that the address is still not confirmed when the driver says it is', async () => {
  await render(<VerifyEmailGate />);
  await fireEvent.press(screen.getByTestId('verify-email-check'));
  await waitFor(() =>
    expect(toastShow).toHaveBeenCalledWith('Your email address is not confirmed yet.', 'error'),
  );
});

it('corrects a mistyped address with the password, and shows the pending one', async () => {
  await render(<VerifyEmailGate />);
  await fireEvent.press(screen.getByTestId('verify-email-correct'));
  await fireEvent.press(screen.getByTestId('verify-email-send'));
  expect(screen.getByText('Password is required.')).toBeTruthy();
  expect(mockPost).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByTestId('verify-email-new'), ' new@example.com ');
  await fireEvent.changeText(screen.getByTestId('verify-email-password'), 'pw');
  mockPost.mockRejectedValueOnce(new ApiError(400, { code: 'INVALID_PASSWORD' }));
  await fireEvent.press(screen.getByTestId('verify-email-send'));
  expect(await screen.findByText('Current password is incorrect')).toBeTruthy();

  mockLoadProfile.mockImplementationOnce(async () => {
    mockAuth.driver.pendingEmail = 'new@example.com';
  });
  await fireEvent.press(screen.getByTestId('verify-email-send'));
  await waitFor(() => expect(screen.getByText(/new@example\.com/)).toBeTruthy());
  expect(mockPost).toHaveBeenLastCalledWith('/v1/portal/auth/correct-email', {
    email: 'new@example.com',
    password: 'pw',
  });
});
