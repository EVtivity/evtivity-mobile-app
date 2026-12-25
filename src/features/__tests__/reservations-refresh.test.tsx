// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The reservations can change in the portal, so the list is read whenever it comes into view.

const mockGetData = jest.fn();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: { getData: (...args: unknown[]) => mockGetData(...args) },
}));

import React from 'react';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationContext } from 'expo-router/react-navigation';
import { useReservations } from '@/features/reservations';

function List(): React.JSX.Element {
  return <Text testID="count">{String(useReservations().data?.length)}</Text>;
}

it('reads the list again when the driver comes back to it', async () => {
  // The app keeps what it read for a minute, except here.
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000, gcTime: Infinity } },
  });
  let focused = true;
  const listeners = new Set<() => void>();
  const navigation = {
    isFocused: () => focused,
    addListener: (_event: string, cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  } as never;
  const focus = (on: boolean): Promise<void> =>
    act(async () => {
      focused = on;
      listeners.forEach((cb) => cb());
    });
  mockGetData.mockResolvedValue([]);
  await render(
    <QueryClientProvider client={client}>
      <NavigationContext.Provider value={navigation}>
        <List />
      </NavigationContext.Provider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('0')).toBeTruthy();
  await focus(false);
  mockGetData.mockResolvedValue([{ id: 'rsv_1' }]);
  await focus(true);
  expect(await screen.findByText('1')).toBeTruthy();
});
