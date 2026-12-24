// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationContext } from 'expo-router/react-navigation';
import { useScreenQuery } from '@/lib/use-screen-query';

/** A screen in a navigator: `setFocused` puts it behind another one and back. */
function navigator(): { navigation: never; setFocused: (on: boolean) => void } {
  let focused = true;
  const listeners = new Set<() => void>();
  return {
    navigation: {
      isFocused: () => focused,
      addListener: (_event: string, cb: () => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    } as never,
    setFocused: (on) => {
      focused = on;
      listeners.forEach((cb) => cb());
    },
  };
}

const read = jest.fn<Promise<string>, []>();

function Probe(): React.JSX.Element {
  const query = useScreenQuery({
    queryKey: ['probe'],
    queryFn: read,
    refetchInterval: 4_000,
    staleTime: 0,
  });
  return <Text testID="value">{query.data ?? 'none'}</Text>;
}

async function renderProbe(navigation?: never): Promise<void> {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <NavigationContext.Provider value={navigation}>
        <Probe />
      </NavigationContext.Provider>
    </QueryClientProvider>,
  );
  await act(() => jest.advanceTimersByTimeAsync(0));
}

beforeEach(() => {
  jest.useFakeTimers();
  read.mockReset().mockResolvedValue('first');
});
afterEach(() => jest.useRealTimers());

it('stops asking behind another screen, keeps its values, and reads again in front', async () => {
  const nav = navigator();
  await renderProbe(nav.navigation);
  await act(() => jest.advanceTimersByTimeAsync(8_000));
  expect(read).toHaveBeenCalledTimes(3);

  await act(async () => nav.setFocused(false));
  await act(() => jest.advanceTimersByTimeAsync(60_000));
  expect(read).toHaveBeenCalledTimes(3);
  expect(screen.getByTestId('value')).toHaveTextContent('first');

  read.mockResolvedValue('second');
  await act(async () => nav.setFocused(true));
  await act(() => jest.advanceTimersByTimeAsync(0));
  expect(read).toHaveBeenCalledTimes(4);
  expect(screen.getByTestId('value')).toHaveTextContent('second');
});

it('asks outside a navigator', async () => {
  await renderProbe();
  await act(() => jest.advanceTimersByTimeAsync(4_000));
  expect(read).toHaveBeenCalledTimes(2);
});
