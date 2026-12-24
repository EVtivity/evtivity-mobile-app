// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The ways into Fleet Invitations, as in the driver portal: an Account row
// while Fleets is on and the list loads (with the open count when there is
// one), and a Home notice while an invitation is open. Fleets off, or a server
// without invitations (404), shows neither.

const mockGet = jest.fn();
const mockPush = jest.fn();

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: { get: (...args: unknown[]) => mockGet(...args) },
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/lib/auth', () => ({
  useAuth: (select: (s: { driver: null; logout: () => void }) => unknown) =>
    select({ driver: null, logout: jest.fn() }),
}));
jest.mock('@/features/avatar', () => ({ useDriverAvatar: () => ({ data: undefined }) }));
jest.mock('@/features/sessions', () => {
  const idle = { data: [], isLoading: false, refetch: () => Promise.resolve() };
  return {
    useActiveSessions: () => idle,
    useRecentSessions: () => idle,
    useSession: () => ({ data: undefined }),
    useStopSession: () => ({ mutate: jest.fn(), isPending: false }),
  };
});
jest.mock('@/lib/home-cards-store', () => ({
  useHomeCards: (select: (s: { cards: string[]; load: () => Promise<void> }) => unknown) =>
    select({ cards: [], load: () => Promise.resolve() }),
}));
jest.mock('@/components/DriverAvatar', () => ({ DriverAvatar: () => null }));
jest.mock('@/components/SessionRow', () => ({ SessionRow: () => null }));
jest.mock('@/components/AppHeader', () => ({ AppHeader: () => null }));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
// The ui barrel pulls in reanimated (no native worklets under jest).
jest.mock('@/components/ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  const Box = ({ children }: { children?: React.ReactNode }) =>
    React.createElement(RN.View, null, children);
  return {
    Screen: Box,
    Skeleton: () => null,
    EmptyState: () => null,
    Card: ({
      children,
      testID,
      onPress,
    }: {
      children?: React.ReactNode;
      testID?: string;
      onPress?: () => void;
    }) => React.createElement(RN.Pressable, { testID, onPress }, children),
    Text: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(RN.Text, null, children),
    Badge: ({ label, testID }: { label: string; testID?: string }) =>
      React.createElement(RN.Text, { testID }, label),
    ListRow: ({
      testID,
      title,
      right,
      onPress,
    }: {
      testID?: string;
      title: string;
      right?: React.ReactNode;
      onPress?: () => void;
    }) =>
      React.createElement(
        RN.Pressable,
        { testID, onPress },
        React.createElement(RN.Text, null, title),
        right,
      ),
    Button: ({ testID }: { testID?: string }) => React.createElement(RN.View, { testID }),
    useToast: () => ({ show: jest.fn() }),
    useConfirm: () => () => Promise.resolve(false),
  };
});

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initTestI18n } from '@/test-utils/i18n';
import { ApiError } from '@/lib/api';
import AccountScreen from '../../../app/(tabs)/account/index';
import HomeScreen from '../../../app/(tabs)/index';

const LIST = '/v1/portal/fleet-invitations';
const invitation = {
  id: 'fin_1',
  fleetName: 'Acme Delivery',
  companyName: 'Acme Inc',
  operatorName: 'EVtivity',
  inviterName: null,
  expiresAt: '2026-12-15T12:00:00.000Z',
  billing: { mode: 'card', fleetName: null, invoicedTo: null },
};

const clients: QueryClient[] = [];

// Whether the served features turn Fleets on, so the list is read after them.
let listExpected = false;

/** Renders and waits until the features and, while Fleets is on, the list have settled. */
async function renderWithQuery(element: React.ReactElement): Promise<void> {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, retry: false } },
  });
  clients.push(client);
  await render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  await waitFor(() => {
    expect(client.isFetching()).toBe(0);
    expect(client.getQueryState(['features'])?.status).toBe('success');
    if (listExpected) {
      expect(client.getQueryState(['fleet-invitations'])?.status).not.toBe('pending');
    }
  }); // React Query tells its observers on the next tick: let the screen render
  // the settled data before the test reads it.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Answers the features read and the invitations list. */
function serve(fleetEnabled: boolean, list: unknown[] | ApiError): void {
  listExpected = fleetEnabled;
  mockGet.mockImplementation((path: string) => {
    if (path === LIST)
      return list instanceof ApiError ? Promise.reject(list) : Promise.resolve(list);
    return Promise.resolve({ fleetEnabled });
  });
}

beforeAll(async () => {
  await initTestI18n();
});

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

describe('Account row', () => {
  it('shows the open count and opens the invitations', async () => {
    serve(true, [invitation, { ...invitation, id: 'fin_2' }]);
    await renderWithQuery(<AccountScreen />);
    const row = await screen.findByTestId('account-row-fleet-invitations');
    expect(screen.getByText('Fleet Invitations')).toBeTruthy();
    expect(screen.getByTestId('account-fleet-invitations-count').props.children).toBe('2');
    await fireEvent.press(row);
    expect(mockPush).toHaveBeenCalledWith('/account/fleet-invitations');
  });

  it('shows the row without a count when nothing is open', async () => {
    serve(true, []);
    await renderWithQuery(<AccountScreen />);
    expect(await screen.findByTestId('account-row-fleet-invitations')).toBeTruthy();
    expect(screen.queryByTestId('account-fleet-invitations-count')).toBeNull();
  });

  it('leaves out the row and reads no list while Fleets is off', async () => {
    serve(false, [invitation]);
    await renderWithQuery(<AccountScreen />);
    await screen.findByTestId('account-row-about');
    expect(screen.queryByTestId('account-row-fleet-invitations')).toBeNull();
    expect(mockGet).not.toHaveBeenCalledWith(LIST);
  });

  it('leaves out the row for a server without invitations', async () => {
    serve(true, new ApiError(404, { error: 'Not Found' }));
    await renderWithQuery(<AccountScreen />);
    expect(mockGet).toHaveBeenCalledWith(LIST);
    expect(screen.queryByTestId('account-row-fleet-invitations')).toBeNull();
  });
});

describe('Home notice', () => {
  it('shows the open count and opens the invitations', async () => {
    serve(true, [invitation]);
    await renderWithQuery(<HomeScreen />);
    const notice = await screen.findByTestId('home-fleet-invitations-notice');
    expect(screen.getByText('Open fleet invitations: 1. Tap to answer.')).toBeTruthy();
    await fireEvent.press(notice);
    expect(mockPush).toHaveBeenCalledWith('/account/fleet-invitations');
  });

  it('stays hidden when nothing is open', async () => {
    serve(true, []);
    await renderWithQuery(<HomeScreen />);
    expect(mockGet).toHaveBeenCalledWith(LIST);
    expect(screen.queryByTestId('home-fleet-invitations-notice')).toBeNull();
  });

  it('stays hidden while Fleets is off', async () => {
    serve(false, [invitation]);
    await renderWithQuery(<HomeScreen />);
    expect(screen.queryByTestId('home-fleet-invitations-notice')).toBeNull();
    expect(mockGet).not.toHaveBeenCalledWith(LIST);
  });
});
