// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The register screen: the API answers the same for a new and a known email
// and signs nobody in, so the screen asks the driver to check the inbox. A new
// account answers every owed legal document (GET /v1/portal/legal/current) with
// one unchecked box each in the operator's order, sent as legalAcceptances by
// document key.

const mockRegister = jest.fn();
const mockReplace = jest.fn();
const mockGet = jest.fn();
const mockFeatures = jest.fn();
const mockLegalCurrent = jest.fn();
const mockOpenBrowser = jest.fn();
let mockPortalUrl = 'https://p.test';

// The screen loads the password policy from GET /v1/security/public and the
// registration switch from GET /v1/portal/features.
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    api: {
      get: (url: string, ...args: unknown[]) => {
        if (url === '/v1/portal/features') return mockFeatures();
        if (url === `/v1/portal/legal/current?lang=${mockAppLanguage}`) return mockLegalCurrent();
        if (url === '/v1/portal/branding') return Promise.resolve({ portalUrl: mockPortalUrl });
        return mockGet(url, ...args);
      },
    },
  };
});

// The language the app shows when the visitor registers (lib/i18n, its own tests).
let mockAppLanguage = 'en';
jest.mock('@/lib/i18n', () => ({ currentAppLanguage: () => mockAppLanguage }));
jest.mock('@/lib/auth', () => ({
  useAuth: (select: (s: { register: typeof mockRegister }) => unknown) =>
    select({ register: mockRegister }),
}));

jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({ replace: mockReplace, push: jest.fn() }),
    Link: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    Redirect: ({ href }: { href: string }) => {
      const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
      return React.createElement(Text, null, `redirect ${href}`);
    },
  };
});

jest.mock('@/components/AuthHeader', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text } =
    jest.requireActual<typeof import('@/components/ui/Text')>('@/components/ui/Text');
  return { AuthHeader: ({ title }: { title: string }) => React.createElement(Text, null, title) };
});
jest.mock('@/components/AuthFooter', () => ({ AuthFooter: () => null }));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mockOpenBrowser(...args),
}));
jest.mock('@/components/PasswordRules', () => ({ PasswordRules: () => null }));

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
    Spinner: () => React.createElement(RN.View, { testID: 'spinner' }),
    Checkbox: ({
      testID,
      label,
      checked,
      onChange,
      children,
    }: {
      testID?: string;
      label: string;
      checked: boolean;
      onChange: (v: boolean) => void;
      children?: React.ReactNode;
    }) =>
      React.createElement(
        RN.View,
        null,
        React.createElement(
          RN.Pressable,
          {
            testID,
            accessibilityRole: 'checkbox',
            accessibilityState: { checked },
            onPress: () => onChange(!checked),
          },
          React.createElement(Text, null, label),
        ),
        children,
      ),
    EmptyState: ({ title, action }: { title: string; action?: React.ReactNode }) =>
      React.createElement(RN.View, null, React.createElement(Text, null, title), action),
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
        RN.View,
        null,
        React.createElement(RN.TextInput, { testID, value, onChangeText }),
        error != null ? React.createElement(Text, null, error) : null,
      ),
  };
});

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initTestI18n } from '@/test-utils/i18n';
import { ApiError } from '@/lib/api';
import RegisterScreen from '../../../app/(auth)/register';

let client: QueryClient;

async function renderScreen(): Promise<void> {
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  await render(
    <QueryClientProvider client={client}>
      <RegisterScreen />
    </QueryClientProvider>,
  );
}

async function fillAndSubmit(): Promise<void> {
  await renderScreen();
  // The form shows once the features confirm registration is open.
  await screen.findByTestId('register-firstName');
  await fireEvent.changeText(screen.getByTestId('register-firstName'), 'Jane');
  await fireEvent.changeText(screen.getByTestId('register-lastName'), 'Doe');
  await fireEvent.changeText(screen.getByTestId('register-email'), ' jane@example.com ');
  await fireEvent.changeText(screen.getByTestId('register-password'), 'Str0ng-Passw0rd!');
  // Submit once the policy loaded, so the screen checks the live one.
  await waitFor(() => expect(client.getQueryState(['security-public'])?.status).toBe('success'));
  await fireEvent.press(screen.getByTestId('register-submit'));
}

beforeAll(async () => {
  await initTestI18n();
});

const NOTHING_OWED = { documents: [], owed: [] };
const TERMS_DOC = {
  key: 'terms_of_service',
  name: 'Terms of Service',
  system: true,
  requirement: 'accept',
  current: { id: 'ldv_t2', number: 2, publishedAt: '2026-12-01T00:00:00Z' },
};
const PRIVACY_DOC = {
  key: 'privacy_policy',
  name: 'Privacy Policy',
  system: true,
  requirement: 'acknowledge',
  current: { id: 'ldv_p1', number: 1, publishedAt: '2026-11-01T00:00:00Z' },
};
const HOUSE_RULES_DOC = {
  key: 'house_rules',
  name: 'Charging House Rules',
  system: false,
  requirement: 'accept',
  current: { id: 'ldv_h1', number: 1, publishedAt: '2026-12-02T00:00:00Z' },
};
const BOTH_OWED = {
  documents: [TERMS_DOC, PRIVACY_DOC],
  owed: [
    { key: 'terms_of_service', versionId: 'ldv_t2', versionNumber: 2, requirement: 'accept' },
    { key: 'privacy_policy', versionId: 'ldv_p1', versionNumber: 1, requirement: 'acknowledge' },
  ],
};
// The operator put its own document between the two system documents.
const THREE_OWED = {
  documents: [PRIVACY_DOC, HOUSE_RULES_DOC, TERMS_DOC],
  owed: [
    { key: 'privacy_policy', versionId: 'ldv_p1', versionNumber: 1, requirement: 'acknowledge' },
    { key: 'house_rules', versionId: 'ldv_h1', versionNumber: 1, requirement: 'accept' },
    { key: 'terms_of_service', versionId: 'ldv_t2', versionNumber: 2, requirement: 'accept' },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPortalUrl = 'https://p.test';
  mockAppLanguage = 'en';
  mockGet.mockResolvedValue({ recaptchaEnabled: false });
  mockFeatures.mockResolvedValue({ registrationEnabled: true });
  mockLegalCurrent.mockResolvedValue(NOTHING_OWED);
});

it('asks the driver to check the inbox, then goes back to sign in', async () => {
  mockRegister.mockResolvedValue(undefined);
  await fillAndSubmit();
  await waitFor(() => expect(screen.getByText('Check Your Email')).toBeTruthy());
  expect(mockRegister).toHaveBeenCalledWith({
    firstName: 'Jane',
    lastName: 'Doe',
    email: 'jane@example.com',
    password: 'Str0ng-Passw0rd!',
    language: 'en',
  });
  expect(
    screen.getByText(
      'We sent an email to jane@example.com. Open the link in it to continue, then sign in.',
    ),
  ).toBeTruthy();
  await fireEvent.press(screen.getByTestId('register-back-to-login'));
  expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
});

it('sends the language the app shows', async () => {
  mockAppLanguage = 'zh-TW';
  mockRegister.mockResolvedValue(undefined);
  try {
    await fillAndSubmit();
    await waitFor(() =>
      expect(mockRegister).toHaveBeenCalledWith(expect.objectContaining({ language: 'zh-TW' })),
    );
  } finally {
    mockAppLanguage = 'en';
  }
});

it('keeps the form and shows a refused registration', async () => {
  mockRegister.mockRejectedValue(
    new ApiError(429, {
      error: 'Server sentence for API users',
      code: 'PHONE_REGISTRATION_LIMITED',
    }),
  );
  await fillAndSubmit();
  await waitFor(() => expect(mockRegister).toHaveBeenCalled());
  expect(
    await screen.findByText(
      'Too many accounts were registered with this phone number. Try again later.',
    ),
  ).toBeTruthy();
  expect(screen.queryByText('Check Your Email')).toBeNull();
  expect(screen.getByTestId('register-submit')).toBeTruthy();
});

it('names the rules a WEAK_PASSWORD reply lists and reloads the policy', async () => {
  mockRegister.mockRejectedValue(
    new ApiError(400, { error: 'Weak password', code: 'WEAK_PASSWORD', missing: ['symbol'] }),
  );
  await fillAndSubmit();
  await waitFor(() => expect(mockRegister).toHaveBeenCalled());
  expect(await screen.findByText('Password needs a special character.')).toBeTruthy();
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
  expect(mockGet).toHaveBeenCalledWith('/v1/security/public');
});

it('checks the live policy before submitting', async () => {
  mockGet.mockResolvedValue({
    passwordPolicy: {
      minLength: 20,
      requireUppercase: true,
      requireLowercase: true,
      requireNumber: true,
      requireSymbol: false,
    },
  });
  await fillAndSubmit();
  expect(await screen.findByText('Password needs at least 20 characters.')).toBeTruthy();
  expect(mockRegister).not.toHaveBeenCalled();
});

it('goes back to sign-in while registration is closed', async () => {
  mockFeatures.mockResolvedValue({ registrationEnabled: false });
  await renderScreen();
  expect(await screen.findByText('redirect /(auth)/login')).toBeTruthy();
  expect(screen.queryByTestId('register-firstName')).toBeNull();
});

it('shows the form on a server that does not report the switch', async () => {
  mockFeatures.mockResolvedValue({ reservationEnabled: true });
  await renderScreen();
  expect(await screen.findByTestId('register-firstName')).toBeTruthy();
  expect(screen.queryByText('redirect /(auth)/login')).toBeNull();
});

it('shows no form while the features load', async () => {
  mockFeatures.mockReturnValue(new Promise(() => undefined));
  await renderScreen();
  expect(screen.getByTestId('spinner')).toBeTruthy();
  expect(screen.queryByTestId('register-firstName')).toBeNull();
  expect(screen.queryByText('redirect /(auth)/login')).toBeNull();
});

it('shows no form and offers a retry when the features cannot be read', async () => {
  mockFeatures.mockRejectedValue(new Error('network'));
  await renderScreen();
  expect(await screen.findByTestId('register-retry')).toBeTruthy();
  expect(screen.queryByTestId('register-firstName')).toBeNull();
  expect(screen.queryByText('redirect /(auth)/login')).toBeNull();
  mockFeatures.mockResolvedValue({ registrationEnabled: true });
  await fireEvent.press(screen.getByTestId('register-retry'));
  expect(await screen.findByTestId('register-firstName')).toBeTruthy();
});

it('keeps the check-your-email card when registration closes after the request', async () => {
  mockRegister.mockResolvedValue(undefined);
  await fillAndSubmit();
  await waitFor(() => expect(screen.getByText('Check Your Email')).toBeTruthy());
  mockFeatures.mockResolvedValue({ registrationEnabled: false });
  await client.refetchQueries({ queryKey: ['features'] });
  expect(screen.getByText('Check Your Email')).toBeTruthy();
  expect(screen.queryByText('redirect /(auth)/login')).toBeNull();
});

describe('legal documents', () => {
  it('shows one unchecked box per owed document and refuses until both are ticked', async () => {
    mockLegalCurrent.mockResolvedValue(BOTH_OWED);
    await fillAndSubmit();
    expect(screen.getByText('I accept the Terms of Service.')).toBeTruthy();
    expect(screen.getByText('I have read the Privacy Policy.')).toBeTruthy();
    expect(screen.getByTestId('register-legal-terms_of_service').props.accessibilityState).toEqual({
      checked: false,
    });
    expect(await screen.findByText('Accept this document to continue.')).toBeTruthy();
    expect(screen.getByText('Confirm that you have read this document to continue.')).toBeTruthy();
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it('sends the current version of each owed document once both are ticked', async () => {
    mockLegalCurrent.mockResolvedValue(BOTH_OWED);
    mockRegister.mockResolvedValue(undefined);
    await fillAndSubmit();
    await fireEvent.press(screen.getByTestId('register-legal-terms_of_service'));
    await fireEvent.press(screen.getByTestId('register-legal-privacy_policy'));
    await fireEvent.press(screen.getByTestId('register-submit'));
    await waitFor(() =>
      expect(mockRegister).toHaveBeenCalledWith(
        expect.objectContaining({
          legalAcceptances: [
            { documentKey: 'terms_of_service', versionId: 'ldv_t2' },
            { documentKey: 'privacy_policy', versionId: 'ldv_p1' },
          ],
        }),
      ),
    );
  });

  it('untick removes the answer again', async () => {
    mockLegalCurrent.mockResolvedValue(BOTH_OWED);
    await fillAndSubmit();
    await fireEvent.press(screen.getByTestId('register-legal-terms_of_service'));
    await fireEvent.press(screen.getByTestId('register-legal-terms_of_service'));
    await fireEvent.press(screen.getByTestId('register-legal-privacy_policy'));
    await fireEvent.press(screen.getByTestId('register-submit'));
    expect(await screen.findByText('Accept this document to continue.')).toBeTruthy();
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it('opens each document from its link', async () => {
    mockLegalCurrent.mockResolvedValue(BOTH_OWED);
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('register-legal-link-privacy_policy'));
    expect(mockOpenBrowser).toHaveBeenCalledWith('https://p.test/privacy-policy');
  });

  it('lists an added document between the system ones in the API order and sends each by key', async () => {
    mockLegalCurrent.mockResolvedValue(THREE_OWED);
    mockRegister.mockResolvedValue(undefined);
    await fillAndSubmit();
    expect(screen.getAllByRole('checkbox').map((box) => box.props.testID)).toEqual([
      'register-legal-privacy_policy',
      'register-legal-house_rules',
      'register-legal-terms_of_service',
    ]);
    // The name comes from the API.
    expect(screen.getByText('I accept the Charging House Rules.')).toBeTruthy();
    expect(await screen.findAllByText('Accept this document to continue.')).toHaveLength(2);
    await fireEvent.press(screen.getByTestId('register-legal-privacy_policy'));
    await fireEvent.press(screen.getByTestId('register-legal-house_rules'));
    await fireEvent.press(screen.getByTestId('register-legal-terms_of_service'));
    await fireEvent.press(screen.getByTestId('register-submit'));
    await waitFor(() => expect(mockRegister).toHaveBeenCalled());
    expect(mockRegister.mock.calls[0][0].legalAcceptances).toEqual([
      { documentKey: 'privacy_policy', versionId: 'ldv_p1' },
      { documentKey: 'house_rules', versionId: 'ldv_h1' },
      { documentKey: 'terms_of_service', versionId: 'ldv_t2' },
    ]);
  });

  it('opens an added document at /legal/<key> on the portal', async () => {
    mockLegalCurrent.mockResolvedValue(THREE_OWED);
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('register-legal-link-house_rules'));
    expect(mockOpenBrowser).toHaveBeenCalledWith('https://p.test/legal/house_rules');
    await fireEvent.press(screen.getByTestId('register-legal-link-terms_of_service'));
    expect(mockOpenBrowser).toHaveBeenLastCalledWith('https://p.test/terms-of-service');
  });

  it('reads the names in the app language', async () => {
    mockAppLanguage = 'de';
    mockLegalCurrent.mockResolvedValue({
      ...THREE_OWED,
      documents: [PRIVACY_DOC, { ...HOUSE_RULES_DOC, name: 'Hausordnung' }, TERMS_DOC],
    });
    await renderScreen();
    expect(await screen.findByTestId('register-legal-house_rules')).toBeTruthy();
    expect(mockLegalCurrent).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Hausordnung/)).toBeTruthy();
  });

  it('opens no link when the portal URL is not http(s)', async () => {
    mockPortalUrl = 'javascript:alert(1)//';
    mockLegalCurrent.mockResolvedValue(BOTH_OWED);
    await renderScreen();
    expect(await screen.findByTestId('register-legal-terms_of_service')).toBeTruthy();
    await waitFor(() => expect(client.getQueryState(['branding'])?.status).toBe('success'));
    expect(screen.queryByTestId('register-legal-link-privacy_policy')).toBeNull();
    expect(screen.queryByTestId('register-legal-link-terms_of_service')).toBeNull();
    expect(mockOpenBrowser).not.toHaveBeenCalled();
  });

  it('opens no link for an added document when the portal URL is not http(s)', async () => {
    mockPortalUrl = 'javascript:alert(1)//';
    mockLegalCurrent.mockResolvedValue(THREE_OWED);
    await renderScreen();
    expect(await screen.findByTestId('register-legal-house_rules')).toBeTruthy();
    await waitFor(() => expect(client.getQueryState(['branding'])?.status).toBe('success'));
    expect(screen.queryByTestId('register-legal-link-house_rules')).toBeNull();
  });

  it('shows a newer version unchecked after its box was ticked for the older one', async () => {
    mockLegalCurrent.mockResolvedValue(BOTH_OWED);
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('register-legal-terms_of_service'));
    await fireEvent.press(screen.getByTestId('register-legal-privacy_policy'));
    mockLegalCurrent.mockResolvedValue({
      ...BOTH_OWED,
      owed: [
        { key: 'terms_of_service', versionId: 'ldv_t3', versionNumber: 3, requirement: 'accept' },
        BOTH_OWED.owed[1],
      ],
    });
    await act(async () => {
      await client.refetchQueries();
    });
    await waitFor(() => expect(mockLegalCurrent).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        screen.getByTestId('register-legal-terms_of_service').props.accessibilityState,
      ).toEqual({ checked: false }),
    );
    expect(screen.getByTestId('register-legal-privacy_policy').props.accessibilityState).toEqual({
      checked: true,
    });
  });

  it('clears the answers and reloads the documents when one was published during the request (409)', async () => {
    mockLegalCurrent.mockResolvedValue(BOTH_OWED);
    mockRegister.mockRejectedValue(
      new ApiError(409, {
        error: 'x',
        code: 'LEGAL_DOCUMENT_VERSION_STALE',
        details: {
          owed: [
            {
              key: 'terms_of_service',
              versionId: 'ldv_t3',
              versionNumber: 3,
              requirement: 'accept',
            },
          ],
        },
      }),
    );
    await fillAndSubmit();
    await fireEvent.press(screen.getByTestId('register-legal-terms_of_service'));
    await fireEvent.press(screen.getByTestId('register-legal-privacy_policy'));
    await fireEvent.press(screen.getByTestId('register-submit'));
    expect(
      await screen.findByText(
        'A newer version of the document was published. Read it and answer again.',
      ),
    ).toBeTruthy();
    expect(mockLegalCurrent).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('register-legal-terms_of_service').props.accessibilityState).toEqual({
      checked: false,
    });
    expect(screen.getByTestId('register-legal-privacy_policy').props.accessibilityState).toEqual({
      checked: false,
    });
    // Still on the form, not the check-your-email card.
    expect(screen.getByTestId('register-submit')).toBeTruthy();
  });

  it('sends no answers while nothing is owed', async () => {
    mockRegister.mockResolvedValue(undefined);
    await fillAndSubmit();
    await waitFor(() => expect(mockRegister).toHaveBeenCalled());
    expect(mockRegister.mock.calls[0][0]).not.toHaveProperty('legalAcceptances');
    expect(screen.queryByTestId('register-legal-terms_of_service')).toBeNull();
  });

  it('treats a server without legal documents (404) as nothing owed', async () => {
    mockLegalCurrent.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND' }));
    await renderScreen();
    expect(await screen.findByTestId('register-firstName')).toBeTruthy();
    expect(screen.queryByTestId('register-legal-terms_of_service')).toBeNull();
  });

  it('waits with a retry while the documents cannot be checked (503)', async () => {
    mockLegalCurrent.mockRejectedValue(
      new ApiError(503, { error: 'x', code: 'LEGAL_ACCEPTANCE_UNAVAILABLE' }),
    );
    await renderScreen();
    expect(
      await screen.findByText(
        'The legal documents cannot be checked right now. Try again shortly.',
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId('register-firstName')).toBeNull();
    mockLegalCurrent.mockResolvedValue(BOTH_OWED);
    await fireEvent.press(screen.getByTestId('register-retry'));
    expect(await screen.findByTestId('register-legal-terms_of_service')).toBeTruthy();
  });

  it('reloads the documents when a newer version was published (400 LEGAL_ACCEPTANCE_REQUIRED)', async () => {
    mockLegalCurrent.mockResolvedValue(BOTH_OWED);
    mockRegister.mockRejectedValue(
      new ApiError(400, { error: 'x', code: 'LEGAL_ACCEPTANCE_REQUIRED' }),
    );
    await fillAndSubmit();
    await fireEvent.press(screen.getByTestId('register-legal-terms_of_service'));
    await fireEvent.press(screen.getByTestId('register-legal-privacy_policy'));
    await fireEvent.press(screen.getByTestId('register-submit'));
    expect(
      await screen.findByText('Accept or acknowledge the legal documents to continue.'),
    ).toBeTruthy();
    expect(mockLegalCurrent).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('register-legal-terms_of_service').props.accessibilityState).toEqual({
      checked: false,
    });
  });
});
