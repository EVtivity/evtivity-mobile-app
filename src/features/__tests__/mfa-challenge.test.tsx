// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Email and SMS MFA codes belong to a challenge: the API checks them only with
// its challengeId. The login screen keeps the id, the MFA screen sends it and
// a resend replaces it.

const mockLogin = jest.fn();
const mockVerifyMfa = jest.fn();
const mockPost = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();

interface Pending {
  mfaToken: string;
  method: string;
  challengeId?: number;
  sentTo?: string;
}

const mockAuthState: {
  mfaPending: Pending | null;
  status: string;
  login: typeof mockLogin;
  verifyMfa: typeof mockVerifyMfa;
  setMfaPending: (p: Pending | null) => void;
} = {
  mfaPending: null,
  status: 'unauthenticated',
  login: mockLogin,
  verifyMfa: mockVerifyMfa,
  setMfaPending: (p) => {
    mockAuthState.mfaPending = p;
  },
};

jest.mock('@/lib/auth', () => ({
  useAuth: (select: (s: typeof mockAuthState) => unknown) => select(mockAuthState),
}));

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: { post: (...args: unknown[]) => mockPost(...args) } };
});

jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: async () => undefined,
  allowScreenCaptureAsync: async () => undefined,
}));

// The sign-up link reads the public features (login-sign-up.test.tsx).
jest.mock('@/features/app-info', () => ({
  useRegistrationStatus: () => ({ state: 'open', retry: () => undefined }),
}));

jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({ replace: mockReplace, push: mockPush }),
    Link: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});

const mockToast = jest.fn();
jest.mock('@/components/AuthHeader', () => ({
  AuthHeader: ({ subtitle }: { subtitle?: string }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const RN = jest.requireActual<typeof import('react-native')>('react-native');
    return React.createElement(RN.Text, { testID: 'auth-subtitle' }, subtitle);
  },
}));
jest.mock('@/components/AuthFooter', () => ({ AuthFooter: () => null }));

// The ui barrel pulls in reanimated (no native worklets under jest).
jest.mock('@/components/ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  const { Text } =
    jest.requireActual<typeof import('@/components/ui/Text')>('@/components/ui/Text');
  const Box = ({ children }: { children?: React.ReactNode }) =>
    React.createElement(RN.View, null, children);
  return {
    Text,
    Screen: Box,
    FormSuccess: ({ message, testID }: { message: string; testID?: string }) =>
      React.createElement(RN.Text, { testID }, message),
    useApiErrorToast: () => jest.fn(),
    useToast: () => ({ show: mockToast }),
    Button: ({
      title,
      testID,
      onPress,
    }: {
      title: string;
      testID?: string;
      onPress?: () => void;
    }) =>
      React.createElement(
        RN.Pressable,
        { testID, onPress, accessibilityRole: 'button' },
        React.createElement(Text, null, title),
      ),
    Field: ({
      testID,
      value,
      onChangeText,
      error,
    }: {
      testID?: string;
      value: string;
      onChangeText: (v: string) => void;
      error?: string;
    }) =>
      React.createElement(
        Box,
        null,
        React.createElement(RN.TextInput, { testID, value, onChangeText }),
        error != null ? React.createElement(Text, null, error) : null,
      ),
  };
});

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/lib/api';
import { initTestI18n } from '@/test-utils/i18n';
import LoginScreen from '../../../app/(auth)/login';
import MfaScreen from '../../../app/(auth)/mfa';

beforeAll(async () => {
  await initTestI18n();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthState.mfaPending = null;
  mockAuthState.status = 'unauthenticated';
  mockVerifyMfa.mockResolvedValue(null);
});

async function signIn(): Promise<void> {
  await render(<LoginScreen />);
  await fireEvent.changeText(screen.getByTestId('login-email'), 'jane@example.com');
  await fireEvent.changeText(screen.getByTestId('login-password'), 'Str0ng-Passw0rd!');
  await fireEvent.press(screen.getByTestId('login-submit'));
}

it('keeps the challenge id of an email code from the login reply', async () => {
  mockLogin.mockResolvedValue({
    mfaRequired: true,
    mfaMethod: 'email',
    mfaToken: 'mt',
    challengeId: 7,
  });
  await signIn();
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/(auth)/mfa'));
  expect(mockAuthState.mfaPending).toEqual({ mfaToken: 'mt', method: 'email', challengeId: 7 });
});

it('keeps no challenge id for a TOTP login', async () => {
  mockLogin.mockResolvedValue({ mfaRequired: true, mfaMethod: 'totp', mfaToken: 'mt' });
  await signIn();
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/(auth)/mfa'));
  expect(mockAuthState.mfaPending).toEqual({ mfaToken: 'mt', method: 'totp' });
});

it('keeps where the code went from the login reply', async () => {
  mockLogin.mockResolvedValue({
    mfaRequired: true,
    mfaMethod: 'email',
    mfaToken: 'mt',
    challengeId: 7,
    sentTo: 'j***@example.com',
  });
  await signIn();
  await waitFor(() =>
    expect(mockAuthState.mfaPending).toMatchObject({ sentTo: 'j***@example.com' }),
  );
  expect(mockAuthState.mfaPending).toEqual({
    mfaToken: 'mt',
    method: 'email',
    challengeId: 7,
    sentTo: 'j***@example.com',
  });
});

it('says where the code went, and only the method on an older server', async () => {
  await initTestI18n();
  mockAuthState.mfaPending = { mfaToken: 'mt', method: 'email', sentTo: 'j***@example.com' };
  await render(<MfaScreen />);
  expect(screen.getByTestId('auth-subtitle')).toHaveTextContent(
    'We sent a 6-digit verification code to j***@example.com. Enter it below.',
  );
  mockAuthState.mfaPending = { mfaToken: 'mt', method: 'email' };
  await screen.rerender(<MfaScreen />);
  expect(screen.getByTestId('auth-subtitle')).toHaveTextContent(
    'Enter the 6-digit verification code from your email',
  );
});

async function enterCode(): Promise<void> {
  await fireEvent.changeText(screen.getByTestId('mfa-code'), ' 123456 ');
  await fireEvent.press(screen.getByTestId('mfa-verify'));
}

it('sends the challenge id with an SMS code', async () => {
  mockAuthState.mfaPending = { mfaToken: 'mt', method: 'sms', challengeId: 7 };
  await render(<MfaScreen />);
  await enterCode();
  await waitFor(() =>
    expect(mockVerifyMfa).toHaveBeenCalledWith('mt', { code: '123456', challengeId: 7 }),
  );
});

it('sends no challenge id with a TOTP code', async () => {
  mockAuthState.mfaPending = { mfaToken: 'mt', method: 'totp' };
  await render(<MfaScreen />);
  await enterCode();
  await waitFor(() => expect(mockVerifyMfa).toHaveBeenCalledWith('mt', { code: '123456' }));
});

it('says that a new code was sent and where, until the driver enters one', async () => {
  await initTestI18n();
  mockAuthState.mfaPending = { mfaToken: 'mt', method: 'email', sentTo: 'j***@example.com' };
  mockPost.mockResolvedValue({ challengeId: 8 });
  await render(<MfaScreen />);
  await fireEvent.press(screen.getByTestId('mfa-resend'));
  expect(await screen.findByTestId('mfa-resent')).toHaveTextContent(
    'We sent a new verification code to j***@example.com.',
  );
  await fireEvent.changeText(screen.getByTestId('mfa-code'), '123456');
  await fireEvent.press(screen.getByTestId('mfa-verify'));
  await waitFor(() => expect(screen.queryByTestId('mfa-resent')).toBeNull());
});

it('sends the challenge id of the resent code', async () => {
  mockAuthState.mfaPending = { mfaToken: 'mt', method: 'email', challengeId: 7 };
  mockPost.mockResolvedValue({ challengeId: 8 });
  await render(<MfaScreen />);
  await fireEvent.press(screen.getByTestId('mfa-resend'));
  await waitFor(() =>
    expect(mockPost).toHaveBeenCalledWith(
      '/v1/portal/auth/mfa/resend',
      { mfaToken: 'mt' },
      { auth: false },
    ),
  );
  await waitFor(() =>
    expect(mockAuthState.mfaPending).toEqual({ mfaToken: 'mt', method: 'email', challengeId: 8 }),
  );
  await enterCode();
  await waitFor(() =>
    expect(mockVerifyMfa).toHaveBeenCalledWith('mt', { code: '123456', challengeId: 8 }),
  );
});

it('says why a code was not sent again, with the wait of the reply', async () => {
  mockAuthState.mfaPending = { mfaToken: 'mt', method: 'sms', challengeId: 7 };
  mockPost.mockRejectedValue(
    new ApiError(
      429,
      {
        error: 'Server sentence for API users',
        code: 'MFA_RESEND_LIMITED',
        retryAfterSeconds: 540,
      },
      540,
    ),
  );
  await render(<MfaScreen />);
  await fireEvent.press(screen.getByTestId('mfa-resend'));
  expect(
    await screen.findByText('Too many verification codes sent. Request another one in 9 min.'),
  ).toBeTruthy();
});

it('signs in with a recovery code, says how many are left, and names a wrong one', async () => {
  mockAuthState.mfaPending = { mfaToken: 'mt', method: 'sms', challengeId: 7 };
  mockVerifyMfa.mockRejectedValueOnce(new ApiError(401, { code: 'MFA_CODE_INVALID' }));
  mockVerifyMfa.mockResolvedValueOnce(3);
  await render(<MfaScreen />);
  await fireEvent.press(screen.getByTestId('mfa-switch'));
  expect(screen.queryByTestId('mfa-resend')).toBeNull();

  await fireEvent.changeText(screen.getByTestId('mfa-recovery-code'), ' ABCDE-FGHIJ ');
  await fireEvent.press(screen.getByTestId('mfa-verify'));
  expect(await screen.findByText('Invalid or already used recovery code. Try again.')).toBeTruthy();
  expect(mockVerifyMfa).toHaveBeenCalledWith('mt', { recoveryCode: 'ABCDE-FGHIJ' });

  await fireEvent.press(screen.getByTestId('mfa-verify'));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('3 recovery codes left'));
  // Back to the code of the method.
  await fireEvent.press(screen.getByTestId('mfa-switch'));
  expect(screen.getByTestId('mfa-code')).toBeTruthy();
});
