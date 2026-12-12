// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The legal acceptance step that replaces the app while the driver owes a
// document: it reads GET /v1/portal/legal, shows each owed document with its
// version and an accept or acknowledge box, posts every answer to POST
// /v1/portal/legal/accept, reloads the documents on 409
// LEGAL_DOCUMENT_VERSION_STALE, keeps the app closed with Retry and Sign Out
// when the documents cannot be read, and offers Download My Data and Delete
// Account to a driver who does not accept.

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockCheckLegal = jest.fn();
const mockLogout = jest.fn();
let mockLegalState: 'owed' | 'unavailable' = 'owed';

// The account deletion status the gate's account data actions read: the reply shape of
// GET /v1/portal/driver/account/deletion (AccountDeletionStatus), nothing blocking it.
const mockDeletionStatus = { proofKinds: [], codeMethod: null, blockers: [], prepaidBalance: null };

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: {
    get: (...args: unknown[]) =>
      args[0] === '/v1/portal/driver/account/deletion'
        ? Promise.resolve(mockDeletionStatus)
        : mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));
jest.mock('@/lib/auth', () => ({
  useAuth: (select: (s: Record<string, unknown>) => unknown) =>
    select({
      legal: mockLegalState,
      checkLegal: mockCheckLegal,
      logout: mockLogout,
      endLocalSession: jest.fn(),
    }),
}));
jest.mock('@/lib/i18n', () => ({ currentAppLanguage: () => 'de' }));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui', () => require('@/test-utils/ui-mock').uiMock);
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initTestI18n } from '@/test-utils/i18n';
import { ApiError } from '@/lib/api';
import type { DriverLegal } from '@/lib/legal';
import { LEGAL_LOAD_TIMEOUT_MS, LegalGate } from '@/components/legal/LegalGate';

const LEGAL = '/v1/portal/legal?lang=de';

const owedBoth: DriverLegal = {
  documents: [
    {
      key: 'terms_of_service',
      name: 'Nutzungsbedingungen',
      system: true,
      requirement: 'accept',
      current: {
        id: 'ldv_t2',
        number: 2,
        publishedAt: '2026-12-01T00:00:00Z',
        html: '<h2>Terms</h2><p>Use the chargers <em>kindly</em>.</p><script>x()</script>',
      },
      acceptance: null,
      owed: true,
    },
    {
      key: 'privacy_policy',
      name: 'Datenschutzerklärung',
      system: true,
      requirement: 'acknowledge',
      current: {
        id: 'ldv_p1',
        number: 1,
        publishedAt: '2026-11-01T00:00:00Z',
        html: '<p>We keep your data safe.</p>',
      },
      acceptance: null,
      owed: true,
    },
  ],
  owed: [
    { key: 'terms_of_service', versionId: 'ldv_t2', versionNumber: 2, requirement: 'accept' },
    { key: 'privacy_policy', versionId: 'ldv_p1', versionNumber: 1, requirement: 'acknowledge' },
  ],
};

const clients: QueryClient[] = [];

async function renderGate(): Promise<QueryClient> {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <LegalGate />
    </QueryClientProvider>,
  );
  return client;
}

function legalReads(): number {
  return mockGet.mock.calls.filter(([path]) => path === LEGAL).length;
}

beforeAll(async () => {
  await initTestI18n();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockLegalState = 'owed';
  mockGet.mockImplementation((path: string) =>
    Promise.resolve(path === LEGAL ? owedBoth : { portalUrl: 'https://p.test' }),
  );
  mockCheckLegal.mockResolvedValue(undefined);
});

afterEach(() => {
  jest.useRealTimers();
  for (const client of clients.splice(0)) client.clear();
});

it('shows each owed document with its version, text and an unchecked box', async () => {
  await renderGate();
  expect(await screen.findByText('Review the Legal Documents')).toBeTruthy();
  expect(screen.getByText('Version 2')).toBeTruthy();
  expect(screen.getByText('Version 1')).toBeTruthy();
  // The text renders as plain text: no script content.
  expect(screen.getByText('Terms')).toBeTruthy();
  expect(screen.getByText('Use the chargers kindly.')).toBeTruthy();
  expect(screen.queryByText(/x\(\)/)).toBeNull();
  // The names come from the API (asked in the app language).
  expect(screen.getByText('Nutzungsbedingungen')).toBeTruthy();
  expect(screen.getByText('I accept the Nutzungsbedingungen.')).toBeTruthy();
  expect(screen.getByText('I have read the Datenschutzerklärung.')).toBeTruthy();
  expect(screen.getByTestId('legal-step-check-terms_of_service').props.accessibilityState).toEqual({
    checked: false,
  });
  // A driver who does not accept can still take the data and leave.
  expect(screen.getByText('Do Not Want to Accept?')).toBeTruthy();
  expect(screen.getByTestId('account-data-download')).toBeTruthy();
  expect(screen.getByTestId('account-data-delete')).toBeTruthy();
});

// The operator put its own document between the two system documents.
const houseRules = {
  key: 'house_rules',
  name: 'Hausordnung',
  system: false,
  requirement: 'accept',
  current: {
    id: 'ldv_h1',
    number: 4,
    publishedAt: '2026-12-02T00:00:00Z',
    html: '<p>Park only while charging.</p>',
  },
  acceptance: null,
  owed: true,
} as const;
const owedThree: DriverLegal = {
  documents: [owedBoth.documents[1]!, houseRules, owedBoth.documents[0]!],
  owed: [
    owedBoth.owed[1]!,
    { key: 'house_rules', versionId: 'ldv_h1', versionNumber: 4, requirement: 'accept' },
    owedBoth.owed[0]!,
  ],
};

it('lists an added document in the API order and answers each by key', async () => {
  mockGet.mockImplementation((path: string) =>
    Promise.resolve(path === LEGAL ? owedThree : { portalUrl: 'https://p.test' }),
  );
  mockPost.mockResolvedValue({ owed: [] });
  await renderGate();
  expect(await screen.findByText('I accept the Hausordnung.')).toBeTruthy();
  expect(screen.getByText('Park only while charging.')).toBeTruthy();
  expect(screen.getByText('Version 4')).toBeTruthy();
  expect(screen.getAllByTestId(/^legal-step-check-/).map((el) => el.props.testID)).toEqual([
    'legal-step-check-privacy_policy',
    'legal-step-check-house_rules',
    'legal-step-check-terms_of_service',
  ]);
  await fireEvent.press(screen.getByTestId('legal-step-check-privacy_policy'));
  await fireEvent.press(screen.getByTestId('legal-step-check-terms_of_service'));
  await fireEvent.press(screen.getByTestId('legal-step-continue'));
  // The added document still needs its box.
  expect(await screen.findByText('Accept this document to continue.')).toBeTruthy();
  expect(mockPost).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('legal-step-check-house_rules'));
  await fireEvent.press(screen.getByTestId('legal-step-continue'));
  await waitFor(() => expect(mockCheckLegal).toHaveBeenCalled());
  expect(mockPost.mock.calls).toEqual([
    ['/v1/portal/legal/accept', { documentKey: 'privacy_policy', versionId: 'ldv_p1' }],
    ['/v1/portal/legal/accept', { documentKey: 'house_rules', versionId: 'ldv_h1' }],
    ['/v1/portal/legal/accept', { documentKey: 'terms_of_service', versionId: 'ldv_t2' }],
  ]);
});

it('asks for every box before it sends anything', async () => {
  await renderGate();
  await fireEvent.press(await screen.findByTestId('legal-step-check-terms_of_service'));
  await fireEvent.press(screen.getByTestId('legal-step-continue'));
  expect(
    await screen.findByText('Confirm that you have read this document to continue.'),
  ).toBeTruthy();
  expect(screen.queryByText('Accept this document to continue.')).toBeNull();
  expect(mockPost).not.toHaveBeenCalled();
});

it('records both answers and opens the app once nothing is owed', async () => {
  mockPost.mockResolvedValueOnce({ owed: [owedBoth.owed[1]] }).mockResolvedValueOnce({ owed: [] });
  await renderGate();
  await fireEvent.press(await screen.findByTestId('legal-step-check-terms_of_service'));
  await fireEvent.press(screen.getByTestId('legal-step-check-privacy_policy'));
  await fireEvent.press(screen.getByTestId('legal-step-continue'));
  await waitFor(() => expect(mockCheckLegal).toHaveBeenCalled());
  expect(mockPost).toHaveBeenCalledWith('/v1/portal/legal/accept', {
    documentKey: 'terms_of_service',
    versionId: 'ldv_t2',
  });
  expect(mockPost).toHaveBeenCalledWith('/v1/portal/legal/accept', {
    documentKey: 'privacy_policy',
    versionId: 'ldv_p1',
  });
});

it('unticks a box again', async () => {
  await renderGate();
  const box = await screen.findByTestId('legal-step-check-terms_of_service');
  await fireEvent.press(box);
  await fireEvent.press(screen.getByTestId('legal-step-check-terms_of_service'));
  expect(screen.getByTestId('legal-step-check-terms_of_service').props.accessibilityState).toEqual({
    checked: false,
  });
});

it('reloads the documents when a newer version replaced the one answered (409)', async () => {
  mockPost.mockRejectedValueOnce(
    new ApiError(409, {
      error: 'stale',
      code: 'LEGAL_DOCUMENT_VERSION_STALE',
      details: { currentVersion: { id: 'ldv_t3', number: 3 } },
    }),
  );
  await renderGate();
  await fireEvent.press(await screen.findByTestId('legal-step-check-terms_of_service'));
  await fireEvent.press(screen.getByTestId('legal-step-check-privacy_policy'));
  const before = legalReads();
  await fireEvent.press(screen.getByTestId('legal-step-continue'));
  expect(
    await screen.findByText(
      'A newer version of the document was published. Read it and answer again.',
    ),
  ).toBeTruthy();
  await waitFor(() => expect(legalReads()).toBe(before + 1));
  expect(screen.getByTestId('legal-step-check-terms_of_service').props.accessibilityState).toEqual({
    checked: false,
  });
  expect(mockCheckLegal).not.toHaveBeenCalled();
});

it('says the answer was not saved on a failure without a code', async () => {
  mockPost.mockRejectedValueOnce(new Error('boom'));
  await renderGate();
  await fireEvent.press(await screen.findByTestId('legal-step-check-terms_of_service'));
  await fireEvent.press(screen.getByTestId('legal-step-check-privacy_policy'));
  await fireEvent.press(screen.getByTestId('legal-step-continue'));
  expect(await screen.findByText('Your answer could not be saved. Try again.')).toBeTruthy();
});

it('keeps the step when another document is still owed after the answers', async () => {
  mockPost.mockResolvedValue({ owed: [owedBoth.owed[0]] });
  await renderGate();
  await fireEvent.press(await screen.findByTestId('legal-step-check-terms_of_service'));
  await fireEvent.press(screen.getByTestId('legal-step-check-privacy_policy'));
  const before = legalReads();
  await fireEvent.press(screen.getByTestId('legal-step-continue'));
  await waitFor(() => expect(legalReads()).toBe(before + 1));
  expect(mockCheckLegal).not.toHaveBeenCalled();
});

it('opens the app when the documents show nothing owed', async () => {
  mockGet.mockImplementation((path: string) =>
    Promise.resolve(path === LEGAL ? { documents: [], owed: [] } : {}),
  );
  await renderGate();
  await waitFor(() => expect(mockCheckLegal).toHaveBeenCalled());
});

it('keeps the app closed with Retry and Sign Out when the documents cannot be read (503)', async () => {
  mockGet.mockImplementation((path: string) =>
    path === LEGAL
      ? Promise.reject(new ApiError(503, { error: 'x', code: 'LEGAL_ACCEPTANCE_UNAVAILABLE' }))
      : Promise.resolve({}),
  );
  await renderGate();
  expect(
    await screen.findByText('The legal documents cannot be checked right now. Try again shortly.'),
  ).toBeTruthy();
  mockGet.mockImplementation((path: string) => Promise.resolve(path === LEGAL ? owedBoth : {}));
  await fireEvent.press(screen.getByTestId('legal-step-retry'));
  expect(await screen.findByText('Version 2')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('legal-step-signout'));
  expect(mockLogout).toHaveBeenCalled();
});

it('names the generic reason when the read fails without a reply', async () => {
  mockGet.mockImplementation((path: string) =>
    path === LEGAL ? Promise.reject(new Error('x')) : Promise.resolve({}),
  );
  await renderGate();
  expect(
    await screen.findByText('The legal documents cannot be checked right now. Try again shortly.'),
  ).toBeTruthy();
});

it('retries /me while the state is unavailable', async () => {
  mockLegalState = 'unavailable';
  let finish: () => void = () => undefined;
  mockCheckLegal.mockReturnValue(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  await renderGate();
  expect(screen.getByTestId('legal-step-unavailable')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('legal-step-retry'));
  expect(mockCheckLegal).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('spinner')).toBeTruthy();
  await act(async () => {
    finish();
  });
  expect(screen.getByTestId('legal-step-unavailable')).toBeTruthy();
  expect(mockGet).not.toHaveBeenCalledWith(LEGAL);
});

it('shows a newer version unchecked after a box was ticked for the older one', async () => {
  const client = await renderGate();
  await fireEvent.press(await screen.findByTestId('legal-step-check-terms_of_service'));
  await fireEvent.press(screen.getByTestId('legal-step-check-privacy_policy'));
  const termsV3 = {
    ...owedBoth.documents[0]!,
    current: { ...owedBoth.documents[0]!.current!, id: 'ldv_t3', number: 3 },
  };
  mockGet.mockImplementation((path: string) =>
    Promise.resolve(
      path === LEGAL ? { ...owedBoth, documents: [termsV3, owedBoth.documents[1]!] } : {},
    ),
  );
  await act(async () => {
    await client.invalidateQueries();
  });
  expect(await screen.findByText('Version 3')).toBeTruthy();
  expect(screen.getByTestId('legal-step-check-terms_of_service').props.accessibilityState).toEqual({
    checked: false,
  });
  // The unchanged version keeps its answer.
  expect(screen.getByTestId('legal-step-check-privacy_policy').props.accessibilityState).toEqual({
    checked: true,
  });
});

it('offers Retry and Sign Out when the documents list nothing owed but /me still owes', async () => {
  mockGet.mockImplementation((path: string) =>
    Promise.resolve(path === LEGAL ? { documents: [], owed: [] } : {}),
  );
  await renderGate();
  expect(await screen.findByTestId('legal-step-unavailable')).toBeTruthy();
  expect(mockCheckLegal).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByTestId('legal-step-signout'));
  expect(mockLogout).toHaveBeenCalled();
  // Retry reads both again; the documents now list what is owed.
  mockGet.mockImplementation((path: string) => Promise.resolve(path === LEGAL ? owedBoth : {}));
  const before = legalReads();
  await fireEvent.press(screen.getByTestId('legal-step-retry'));
  expect(await screen.findByText('Version 2')).toBeTruthy();
  expect(legalReads()).toBe(before + 1);
  expect(mockCheckLegal).toHaveBeenCalledTimes(2);
});

it('shows Sign Out while loading and offers Retry when the documents do not load in time', async () => {
  jest.useFakeTimers();
  mockGet.mockImplementation((path: string) =>
    path === LEGAL ? new Promise(() => undefined) : Promise.resolve({}),
  );
  await renderGate();
  expect(screen.getByTestId('legal-step-waiting')).toBeTruthy();
  expect(screen.getByTestId('legal-step-signout')).toBeTruthy();
  await act(async () => {
    jest.advanceTimersByTime(LEGAL_LOAD_TIMEOUT_MS - 1);
  });
  expect(screen.queryByTestId('legal-step-unavailable')).toBeNull();
  await act(async () => {
    jest.advanceTimersByTime(1);
  });
  expect(screen.getByTestId('legal-step-unavailable')).toBeTruthy();
  expect(screen.getByTestId('legal-step-signout')).toBeTruthy();
  mockGet.mockImplementation((path: string) => Promise.resolve(path === LEGAL ? owedBoth : {}));
  await fireEvent.press(screen.getByTestId('legal-step-retry'));
  expect(await screen.findByText('Version 2')).toBeTruthy();
  expect(mockCheckLegal).toHaveBeenCalled();
});

it('keeps Sign Out on the spinner while /me is read again', async () => {
  mockLegalState = 'unavailable';
  mockCheckLegal.mockReturnValue(new Promise<void>(() => undefined));
  await renderGate();
  await fireEvent.press(screen.getByTestId('legal-step-retry'));
  expect(screen.getByTestId('spinner')).toBeTruthy();
  expect(screen.getByTestId('legal-step-signout')).toBeTruthy();
});
