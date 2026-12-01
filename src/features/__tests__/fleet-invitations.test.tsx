// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The Fleet Invitations screen, rendered with the real English catalogue and a
// mocked API: it lists the open invitations, accepts or declines one after a
// confirmation through POST /v1/portal/fleet-invitations/:id/accept or
// /decline, and on a refusal (404 FLEET_INVITATION_NOT_FOUND, 409
// FLEET_INVITATION_NOT_PENDING) shows the translated message and reloads.

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockToast = jest.fn();
const mockConfirm = jest.fn();

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    patch: jest.fn(),
    del: jest.fn(),
  },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => null }));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));

// The ui barrel pulls in reanimated (no native worklets under jest).
jest.mock('@/components/ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  const { apiErrorMessage } = jest.requireActual<typeof import('@/lib/api')>('@/lib/api');
  const { useTranslation } = jest.requireActual<typeof import('react-i18next')>('react-i18next');
  const Box = ({ children }: { children?: React.ReactNode }) =>
    React.createElement(RN.View, null, children);
  return {
    Text: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(RN.Text, null, children),
    Screen: Box,
    BackButton: () => null,
    Spinner: () => null,
    EmptyState: ({ title, action }: { title: string; action?: React.ReactNode }) =>
      React.createElement(RN.View, null, React.createElement(RN.Text, null, title), action),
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
        React.createElement(RN.Text, null, title),
      ),
    ListItemCard: ({
      title,
      subtitle,
      footer,
      testID,
    }: {
      title: string;
      subtitle?: string;
      footer?: React.ReactNode;
      testID?: string;
    }) =>
      React.createElement(
        RN.View,
        { testID },
        React.createElement(RN.Text, null, title),
        subtitle != null ? React.createElement(RN.Text, null, subtitle) : null,
        footer,
      ),
    useToast: () => ({ show: mockToast }),
    useApiErrorToast: () => {
      const { t } = useTranslation();
      return (err: unknown) => mockToast(apiErrorMessage(err, t), 'error');
    },
    useConfirm: () => mockConfirm,
  };
});

import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initTestI18n } from '@/test-utils/i18n';
import { ApiError } from '@/lib/api';
import type { FleetInvitation } from '@/lib/fleet-invitations';
import FleetInvitationsScreen from '../../../app/(tabs)/account/fleet-invitations';

const LIST = '/v1/portal/fleet-invitations';

const invitation: FleetInvitation = {
  id: 'fin_1',
  fleetName: 'Acme Delivery',
  companyName: 'Acme Inc',
  operatorName: 'EVtivity',
  inviterName: 'Jane Manager',
  expiresAt: '2026-12-15T12:00:00.000Z',
  billing: { mode: 'account', fleetName: 'Acme Delivery', invoicedTo: 'fleet' },
};

const clients: QueryClient[] = [];

async function renderScreen() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  clients.push(client);
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  const screen = await render(
    <QueryClientProvider client={client}>
      <FleetInvitationsScreen />
    </QueryClientProvider>,
  );
  await idle(client);
  return { screen, invalidate, client };
}

/** Waits until no read or answer runs, and the screen has rendered the result. */
async function idle(client: QueryClient): Promise<void> {
  await waitFor(() => {
    expect(client.isFetching()).toBe(0);
    expect(client.isMutating()).toBe(0);
  });
  // React Query tells its observers on the next tick: let the screen render
  // the settled data before the test goes on.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function listCalls(): number {
  return mockGet.mock.calls.filter(([path]) => path === LIST).length;
}

beforeAll(async () => {
  await initTestI18n();
});

beforeEach(() => {
  jest.clearAllMocks();
  // Fleets on: the features read answers for the list query to run.
  mockGet.mockImplementation((path: string) =>
    Promise.resolve(path === LIST ? [invitation] : { fleetEnabled: true }),
  );
  mockConfirm.mockResolvedValue(true);
});

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

it('lists the company, fleet, sender, who pays and expiry of each invitation', async () => {
  const { screen } = await renderScreen();
  expect(await screen.findByText('Acme Delivery')).toBeTruthy();
  expect(screen.getByText('Company: Acme Inc')).toBeTruthy();
  expect(screen.getByText('Invited by Jane Manager')).toBeTruthy();
  expect(
    screen.getByText(
      'After joining, your charging is billed to Acme Delivery. You do not need a payment card.',
    ),
  ).toBeTruthy();
  expect(screen.getByText('Expires on Dec 15, 2026')).toBeTruthy();
});

it('names the member invoice and leaves out an unknown sender', async () => {
  mockGet.mockImplementation((path: string) =>
    Promise.resolve(
      path === LIST
        ? [
            {
              ...invitation,
              inviterName: null,
              billing: { mode: 'account', fleetName: 'Acme Delivery', invoicedTo: 'member' },
            },
          ]
        : { fleetEnabled: true },
    ),
  );
  const { screen } = await renderScreen();
  expect(
    await screen.findByText(
      'After joining, your charging is charged on account of Acme Delivery and invoiced to you each month.',
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/Invited by/)).toBeNull();
});

it('shows the empty state without invitations', async () => {
  mockGet.mockImplementation((path: string) =>
    Promise.resolve(path === LIST ? [] : { fleetEnabled: true }),
  );
  const { screen } = await renderScreen();
  expect(await screen.findByText('You have no open fleet invitations.')).toBeTruthy();
});

it('accepts after the confirmation and reloads the list and the billing', async () => {
  mockPost.mockResolvedValue({ id: 'fin_1', status: 'accepted' });
  const { screen, invalidate, client } = await renderScreen();
  await fireEvent.press(await screen.findByTestId('fleet-invitation-accept-fin_1'));
  await waitFor(() =>
    expect(mockPost).toHaveBeenCalledWith('/v1/portal/fleet-invitations/fin_1/accept', {}),
  );
  expect(mockConfirm).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Join the Fleet', confirmText: 'Accept', destructive: false }),
  );
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('You joined the fleet.', 'success'));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['fleet-invitations'] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['driver-billing'] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['pricing'] });
  await idle(client);
});

it('declines after the confirmation and reloads the list', async () => {
  mockPost.mockResolvedValue({ id: 'fin_1', status: 'declined' });
  const { screen, invalidate, client } = await renderScreen();
  const before = listCalls();
  await fireEvent.press(await screen.findByTestId('fleet-invitation-decline-fin_1'));
  await waitFor(() =>
    expect(mockPost).toHaveBeenCalledWith('/v1/portal/fleet-invitations/fin_1/decline', {}),
  );
  expect(mockConfirm).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'Decline Invitation',
      confirmText: 'Decline',
      destructive: true,
    }),
  );
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Invitation declined.', 'success'));
  await waitFor(() => expect(listCalls()).toBeGreaterThan(before));
  // A decline changes no billing.
  expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['driver-billing'] });
  await idle(client);
});

it('sends nothing when the driver cancels the confirmation', async () => {
  mockConfirm.mockResolvedValue(false);
  const { screen } = await renderScreen();
  await fireEvent.press(await screen.findByTestId('fleet-invitation-accept-fin_1'));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
  expect(mockPost).not.toHaveBeenCalled();
});

it.each([
  [404, 'FLEET_INVITATION_NOT_FOUND', 'accept', 'The fleet invitation was not found.'],
  [
    409,
    'FLEET_INVITATION_NOT_PENDING',
    'decline',
    'This invitation is no longer open. It was accepted, declined, revoked or has expired.',
  ],
])('shows %i %s and reloads the list', async (status, code, action, message) => {
  mockPost.mockRejectedValue(new ApiError(status, { code, error: 'refused' }));
  const { screen, client } = await renderScreen();
  const before = listCalls();
  await fireEvent.press(await screen.findByTestId(`fleet-invitation-${action}-fin_1`));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(message, 'error'));
  await waitFor(() => expect(listCalls()).toBeGreaterThan(before));
  await idle(client);
});

it('offers a retry when the list cannot be read', async () => {
  mockGet.mockImplementation((path: string) =>
    path === LIST
      ? Promise.reject(new ApiError(500, { error: 'boom' }))
      : Promise.resolve({ fleetEnabled: true }),
  );
  const { screen, client } = await renderScreen();
  expect(await screen.findByText('The invitation could not be loaded.')).toBeTruthy();
  const before = listCalls();
  await fireEvent.press(screen.getByTestId('fleet-invitations-retry'));
  await waitFor(() => expect(listCalls()).toBeGreaterThan(before));
  await idle(client);
});
