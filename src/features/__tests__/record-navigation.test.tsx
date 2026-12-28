// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// A detail screen keeps what is typed and requested on it. Another record opens a
// new screen, also while one is open in the same tab, so nothing of the first
// record reaches it. Run in expo-router's test renderer with the app's tabs.

jest.mock('@/components/TabBar', () => ({ TabBar: () => null }));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));

import React from 'react';
import { TextInput } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { act, fireEvent, screen } from '@testing-library/react-native';
import TabsLayout from '../../../app/(tabs)/_layout';

function Detail(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [text, setText] = React.useState('');
  return <TextInput testID={`field-${id}`} value={text} onChangeText={setText} />;
}

const stack = (): React.JSX.Element => <Stack screenOptions={{ headerShown: false }} />;
const empty = (): null => null;

it.each([true, false])('another record starts empty (from another tab: %s)', async (left) => {
  await renderRouter(
    {
      _layout: stack,
      '(tabs)/_layout': TabsLayout,
      '(tabs)/index': empty,
      '(tabs)/charge/index': empty,
      '(tabs)/activity': empty,
      '(tabs)/reservations/index': empty,
      '(tabs)/account/index': empty,
      '(tabs)/session/_layout': stack,
      '(tabs)/session/[id]': Detail,
      '(tabs)/support/index': empty,
      '(tabs)/favorites': empty,
      '(tabs)/watching': empty,
      '(tabs)/statement': empty,
    },
    { initialUrl: '/' },
  );
  const open = (id: string): Promise<void> =>
    act(async () => router.push({ pathname: '/session/[id]', params: { id } }));
  await open('ses_1');
  await fireEvent.changeText(screen.getByTestId('field-ses_1'), 'typed for the first');
  if (left) await act(async () => router.navigate('/(tabs)/activity'));
  await open('ses_2');
  expect(screen.getByTestId('field-ses_2').props.value).toBe('');
});
