// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Download My Data and Delete Account: the export goes to the share sheet
// (a 429 names its wait), the delete dialog reads GET
// /v1/portal/driver/account/deletion, shows what stops a deletion, asks for a
// proof the account takes (an emailed or texted code is sent through POST
// /v1/portal/driver/mfa/factor-proof), handles the 409 refusals and a 400 with
// proofKinds, and on success clears the stored tokens.

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockShareData = jest.fn();
const mockEndLocalSession = jest.fn();
const mockOpenBrowser = jest.fn();

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));
jest.mock('@/lib/account-data', () => ({
  ...jest.requireActual<typeof import('@/lib/account-data')>('@/lib/account-data'),
  shareAccountData: () => mockShareData(),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: (select: (s: Record<string, unknown>) => unknown) =>
    select({ endLocalSession: mockEndLocalSession }),
}));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui', () => require('@/test-utils/ui-mock').uiMock);
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mockOpenBrowser(...args),
}));

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initTestI18n } from '@/test-utils/i18n';
import { confirmAsk, toastShow } from '@/test-utils/ui-mock';
import { ApiError } from '@/lib/api';
import type { AccountDeletionStatus } from '@/lib/account-data';
import { AccountDataActions } from '@/components/account/AccountDataActions';

const STATUS = '/v1/portal/driver/account/deletion';
const DELETE = '/v1/portal/driver/account/delete';
const FACTOR_PROOF = '/v1/portal/driver/mfa/factor-proof';

let status: AccountDeletionStatus;
const clients: QueryClient[] = [];

async function renderActions(): Promise<void> {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <AccountDataActions />
    </QueryClientProvider>,
  );
}

function deleteDisabled(): boolean {
  return screen.getByTestId('account-data-delete').props.accessibilityState.disabled === true;
}

/** Waits until the status read enables Delete Account, then presses it. */
async function pressDelete(): Promise<void> {
  await waitFor(() => expect(deleteDisabled()).toBe(false));
  await fireEvent.press(screen.getByTestId('account-data-delete'));
}

async function openDelete(): Promise<void> {
  await renderActions();
  await pressDelete();
  await screen.findByText('Delete Your Account?');
  await waitFor(() => expect(mockGet).toHaveBeenCalledWith(STATUS));
}

function postsTo(path: string): unknown[][] {
  return mockPost.mock.calls.filter(([p]) => p === path);
}

beforeAll(async () => {
  await initTestI18n();
});

beforeEach(() => {
  jest.clearAllMocks();
  status = { proofKinds: ['password'], codeMethod: null, blockers: [] };
  mockGet.mockImplementation((path: string) =>
    Promise.resolve(path === STATUS ? status : { portalUrl: 'https://p.test' }),
  );
  mockEndLocalSession.mockResolvedValue(undefined);
});

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

describe('Download My Data', () => {
  it('hands the export to the share sheet', async () => {
    mockShareData.mockResolvedValue(undefined);
    await renderActions();
    await fireEvent.press(screen.getByTestId('account-data-download'));
    await waitFor(() => expect(mockShareData).toHaveBeenCalledTimes(1));
    expect(toastShow).not.toHaveBeenCalled();
  });

  it('names the wait of a rate limit (429)', async () => {
    mockShareData.mockRejectedValue(new ApiError(429, { error: 'Too many', code: 'RATE_LIMITED' }));
    await renderActions();
    await fireEvent.press(screen.getByTestId('account-data-download'));
    await waitFor(() =>
      expect(toastShow).toHaveBeenCalledWith(
        'Too many requests. Wait a moment and try again.',
        'error',
      ),
    );
  });

  it('says the download failed when saving or sharing fails', async () => {
    mockShareData.mockRejectedValue(new Error('disk full'));
    await renderActions();
    await fireEvent.press(screen.getByTestId('account-data-download'));
    await waitFor(() =>
      expect(toastShow).toHaveBeenCalledWith(
        'Your data could not be downloaded. Try again.',
        'error',
      ),
    );
  });
});

describe('Delete Account', () => {
  it('reads the status when the section renders and keeps Delete Account off until then', async () => {
    let answer: (v: AccountDeletionStatus) => void = () => undefined;
    mockGet.mockImplementation((path: string) =>
      path === STATUS
        ? new Promise((resolve) => {
            answer = resolve;
          })
        : Promise.resolve({ portalUrl: 'https://p.test' }),
    );
    await renderActions();
    await waitFor(() => expect(mockGet).toHaveBeenCalledWith(STATUS));
    expect(deleteDisabled()).toBe(true);
    answer(status);
    await waitFor(() => expect(deleteDisabled()).toBe(false));
  });

  it.each([
    ['DRIVER_HAS_ACTIVE_SESSION', '• A charging session is in progress. Stop it first.'],
    ['DRIVER_HAS_OPEN_PAYMENT_HOLD', '• A payment is still open. Try again once it is settled.'],
    ['DRIVER_HAS_UNPAID_BALANCE', '• You have an unpaid invoice. Pay it first.'],
    [
      'DRIVER_HAS_UNSETTLED_CHARGES',
      '• Some charges are not settled yet. Contact support to settle them.',
    ],
  ] as const)('disables Delete Account and shows why beside it with %s', async (blocker, text) => {
    status = { proofKinds: ['password'], codeMethod: null, blockers: [blocker] };
    await renderActions();
    const inline = await screen.findByTestId('account-delete-blocked-inline');
    expect(inline).toBeTruthy();
    expect(screen.getByText('Your account cannot be deleted right now:')).toBeTruthy();
    expect(screen.getByText(text)).toBeTruthy();
    expect(deleteDisabled()).toBe(true);
  });

  it('keeps Delete Account on with prepaid credit, a warning only', async () => {
    status = {
      proofKinds: ['password'],
      codeMethod: null,
      blockers: [],
      prepaidBalance: { cents: 1250, currency: 'USD' },
    };
    await renderActions();
    await waitFor(() => expect(deleteDisabled()).toBe(false));
    expect(screen.queryByTestId('account-delete-blocked-inline')).toBeNull();
  });

  it('lists a blocker that came up after the section rendered and offers no proof', async () => {
    await renderActions();
    await waitFor(() => expect(deleteDisabled()).toBe(false));
    status = {
      proofKinds: ['password'],
      codeMethod: null,
      blockers: ['DRIVER_HAS_ACTIVE_SESSION', 'DRIVER_HAS_UNPAID_BALANCE'],
    };
    await fireEvent.press(screen.getByTestId('account-data-delete'));
    expect(await screen.findByTestId('account-delete-blockers')).toBeTruthy();
    expect(screen.queryByTestId('account-delete-proof')).toBeNull();
    expect(screen.getByTestId('account-delete-confirm').props.accessibilityState).toEqual({
      disabled: true,
    });
  });

  it('warns that prepaid credit is lost before the proof, and still allows the deletion', async () => {
    status = {
      proofKinds: ['password'],
      codeMethod: null,
      blockers: [],
      prepaidBalance: { cents: 1250, currency: 'USD' },
    };
    mockPost.mockResolvedValue({ erasedAt: '2026-12-04T00:00:00Z' });
    await openDelete();
    expect(
      await screen.findByText(
        'You have $12.50 of prepaid credit on your RFID cards. Deleting your account does not refund it, and the credit is lost.',
      ),
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('account-delete-password'), 'pw');
    await fireEvent.press(screen.getByTestId('account-delete-confirm'));
    await waitFor(() => expect(mockEndLocalSession).toHaveBeenCalled());
  });

  it('shows no prepaid warning when the cards hold no credit', async () => {
    status = { proofKinds: ['password'], codeMethod: null, blockers: [], prepaidBalance: null };
    await openDelete();
    expect(await screen.findByTestId('account-delete-password')).toBeTruthy();
    expect(screen.queryByTestId('account-delete-prepaid')).toBeNull();
  });

  it('asks for the password, deletes and clears the stored tokens', async () => {
    mockPost.mockResolvedValue({ erasedAt: '2026-12-04T00:00:00Z' });
    await openDelete();
    await fireEvent.press(await screen.findByTestId('account-delete-confirm'));
    expect(await screen.findByText("Confirm it's you first.")).toBeTruthy();
    expect(postsTo(DELETE)).toHaveLength(0);
    await fireEvent.changeText(screen.getByTestId('account-delete-password'), 'pw');
    await fireEvent.press(screen.getByTestId('account-delete-confirm'));
    await waitFor(() => expect(mockEndLocalSession).toHaveBeenCalled());
    expect(mockPost).toHaveBeenCalledWith(DELETE, { proof: { kind: 'password', password: 'pw' } });
    expect(confirmAsk).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Account Deleted', notice: true }),
    );
    expect(screen.queryByText('Delete Your Account?')).toBeNull();
  });

  it('shows a refusal that came up meanwhile (409) and reads the status again', async () => {
    mockPost.mockRejectedValue(
      new ApiError(409, { error: 'x', code: 'DRIVER_HAS_OPEN_PAYMENT_HOLD' }),
    );
    await openDelete();
    await fireEvent.changeText(await screen.findByTestId('account-delete-password'), 'pw');
    const reads = mockGet.mock.calls.filter(([p]) => p === STATUS).length;
    await fireEvent.press(screen.getByTestId('account-delete-confirm'));
    expect(
      await screen.findByText('A payment is still open. Try again once it is settled.'),
    ).toBeTruthy();
    await waitFor(() =>
      expect(mockGet.mock.calls.filter(([p]) => p === STATUS).length).toBe(reads + 1),
    );
    expect(mockEndLocalSession).not.toHaveBeenCalled();
  });

  it('clears a wrong password and shows why', async () => {
    mockPost.mockRejectedValue(
      new ApiError(400, { error: 'Current password is incorrect', code: 'INVALID_PASSWORD' }),
    );
    await openDelete();
    await fireEvent.changeText(await screen.findByTestId('account-delete-password'), 'bad');
    await fireEvent.press(screen.getByTestId('account-delete-confirm'));
    expect(await screen.findByText('Current password is incorrect')).toBeTruthy();
    expect(screen.getByTestId('account-delete-password').props.value).toBe('');
  });

  it('reads the accepted kinds again after a 400 with proofKinds', async () => {
    mockPost.mockRejectedValue(
      new ApiError(400, {
        error: 'A second factor is required',
        code: 'VALIDATION_ERROR',
        proofKinds: ['totp', 'recovery_code'],
      }),
    );
    await openDelete();
    await fireEvent.changeText(await screen.findByTestId('account-delete-password'), 'pw');
    status = { proofKinds: ['totp', 'recovery_code'], codeMethod: null, blockers: [] };
    await fireEvent.press(screen.getByTestId('account-delete-confirm'));
    expect(await screen.findByTestId('account-delete-code')).toBeTruthy();
    expect(screen.getByText('Authenticator App Code')).toBeTruthy();
  });

  it('says the deletion failed when the reply has no reason', async () => {
    mockPost.mockRejectedValue(new Error('x'));
    await openDelete();
    await fireEvent.changeText(await screen.findByTestId('account-delete-password'), 'pw');
    await fireEvent.press(screen.getByTestId('account-delete-confirm'));
    expect(await screen.findByText('Your account could not be deleted. Try again.')).toBeTruthy();
  });

  it('takes an authenticator code or a recovery code', async () => {
    status = { proofKinds: ['totp', 'recovery_code'], codeMethod: null, blockers: [] };
    mockPost.mockResolvedValue({ erasedAt: 'x' });
    await openDelete();
    await fireEvent.press(await screen.findByTestId('segment-recovery_code'));
    await fireEvent.changeText(screen.getByTestId('account-delete-recovery-code'), ' abcd-efgh ');
    await fireEvent.press(screen.getByTestId('account-delete-confirm'));
    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(DELETE, {
        proof: { kind: 'recovery_code', recoveryCode: 'abcd-efgh' },
      }),
    );
  });

  it('sends a texted code when the code kind shows and sends it with its challenge', async () => {
    status = { proofKinds: ['code', 'recovery_code'], codeMethod: 'sms', blockers: [] };
    mockPost.mockImplementation((path: string) =>
      Promise.resolve(path === FACTOR_PROOF ? { challengeId: 41 } : { erasedAt: 'x' }),
    );
    await openDelete();
    expect(await screen.findByText('We sent a verification code to your phone.')).toBeTruthy();
    expect(screen.getByText('Text Message Code')).toBeTruthy();
    // Prepared for the deletion: the API refuses a deletion proof prepared for a factor change.
    expect(postsTo(FACTOR_PROOF)).toEqual([
      [FACTOR_PROOF, { kind: 'code', purpose: 'delete_account' }],
    ]);
    await fireEvent.changeText(screen.getByTestId('account-delete-code'), '123456');
    await fireEvent.press(screen.getByTestId('account-delete-confirm'));
    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(DELETE, {
        proof: { kind: 'code', code: '123456', challengeId: 41 },
      }),
    );
  });

  it('keeps a still valid code after a wrong one and sends a new one after another failure', async () => {
    status = { proofKinds: ['code', 'recovery_code'], codeMethod: 'email', blockers: [] };
    let deletes = 0;
    mockPost.mockImplementation((path: string) => {
      if (path === FACTOR_PROOF) return Promise.resolve({ challengeId: 7 });
      deletes += 1;
      return Promise.reject(
        deletes === 1
          ? new ApiError(400, { error: 'Invalid verification code', code: 'MFA_CODE_INVALID' })
          : new ApiError(400, { error: 'x', code: 'MFA_CHALLENGE_EXHAUSTED' }),
      );
    });
    await openDelete();
    expect(
      await screen.findByText('We sent a verification code to your email address.'),
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('account-delete-code'), '111111');
    await fireEvent.press(screen.getByTestId('account-delete-confirm'));
    expect(await screen.findByText('This code is wrong or no longer valid.')).toBeTruthy();
    expect(postsTo(FACTOR_PROOF)).toHaveLength(1);
    expect(screen.getByTestId('account-delete-code').props.value).toBe('');
    await fireEvent.changeText(screen.getByTestId('account-delete-code'), '222222');
    await fireEvent.press(screen.getByTestId('account-delete-confirm'));
    expect(
      await screen.findByText('Too many failed attempts. Request a new verification code.'),
    ).toBeTruthy();
    await waitFor(() => expect(postsTo(FACTOR_PROOF)).toHaveLength(2));
  });

  it('resends a code on request and names a resend limit', async () => {
    status = { proofKinds: ['code'], codeMethod: 'email', blockers: [] };
    mockPost
      .mockResolvedValueOnce({ challengeId: 1 })
      .mockRejectedValueOnce(new ApiError(429, { error: 'x', code: 'MFA_RESEND_LIMITED' }));
    await openDelete();
    await screen.findByText('We sent a verification code to your email address.');
    await fireEvent.press(screen.getByTestId('account-delete-resend'));
    expect(
      await screen.findByText(
        'Too many verification codes sent. Wait before you request another one.',
      ),
    ).toBeTruthy();
  });

  it('says the code was not sent on a failure without a reply', async () => {
    status = { proofKinds: ['code'], codeMethod: 'email', blockers: [] };
    mockPost.mockRejectedValueOnce(new Error('x'));
    await openDelete();
    expect(
      await screen.findByText('The verification code could not be sent. Try again.'),
    ).toBeTruthy();
  });

  it('switching kinds reuses a code sent moments ago', async () => {
    status = { proofKinds: ['code', 'recovery_code'], codeMethod: 'email', blockers: [] };
    mockPost.mockResolvedValue({ challengeId: 3 });
    await openDelete();
    await screen.findByText('We sent a verification code to your email address.');
    await fireEvent.press(screen.getByTestId('segment-recovery_code'));
    await fireEvent.press(screen.getByTestId('segment-code'));
    expect(screen.getByText('We sent a verification code to your email address.')).toBeTruthy();
    expect(postsTo(FACTOR_PROOF)).toHaveLength(1);
  });

  it('sends a passkey-only account to the portal', async () => {
    status = { proofKinds: ['passkey'], codeMethod: null, blockers: [] };
    await openDelete();
    expect(
      await screen.findByText(
        'Your account is confirmed with a passkey, which this app cannot use. Delete your account in the driver portal.',
      ),
    ).toBeTruthy();
    expect(screen.getByTestId('account-delete-confirm').props.accessibilityState).toEqual({
      disabled: true,
    });
    await fireEvent.press(screen.getByTestId('account-delete-open-portal'));
    expect(mockOpenBrowser).toHaveBeenCalledWith('https://p.test/account/data');
  });

  it('offers a retry when the status cannot be read', async () => {
    mockGet.mockImplementation((path: string) =>
      path === STATUS ? Promise.reject(new Error('x')) : Promise.resolve({}),
    );
    await openDelete();
    expect(
      await screen.findByText(
        'This information could not be loaded. Close the dialog and try again.',
      ),
    ).toBeTruthy();
    mockGet.mockImplementation((path: string) => Promise.resolve(path === STATUS ? status : {}));
    await fireEvent.press(screen.getByTestId('account-delete-status-retry'));
    expect(await screen.findByTestId('account-delete-password')).toBeTruthy();
  });

  it('sends no code before the dialog opens and a new one after it reopens', async () => {
    status = { proofKinds: ['code'], codeMethod: 'email', blockers: [] };
    mockPost.mockResolvedValue({ challengeId: 9 });
    await renderActions();
    expect(postsTo(FACTOR_PROOF)).toHaveLength(0);
    await pressDelete();
    await waitFor(() => expect(postsTo(FACTOR_PROOF)).toHaveLength(1));
    await fireEvent.press(screen.getByText('Cancel'));
    expect(screen.queryByText('Delete Your Account?')).toBeNull();
    await pressDelete();
    await waitFor(() => expect(postsTo(FACTOR_PROOF)).toHaveLength(2));
  });
});
