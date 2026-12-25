// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The ui barrel pulls in reanimated (no native worklets under jest). Load only
// the primitives this component renders.
jest.mock('@/components/ui', () => ({
  Card: jest.requireActual('@/components/ui/Card').Card,
  Text: jest.requireActual('@/components/ui/Text').Text,
  Badge: jest.requireActual('@/components/ui/Badge').Badge,
}));

const mockAuth: { driver: { distanceUnit: string } | null } = { driver: null };
jest.mock('@/lib/auth', () => ({
  useAuth: (select: (state: typeof mockAuth) => unknown) => select(mockAuth),
}));

import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { initTestI18n } from '@/test-utils/i18n';
import { StationCard } from '@/components/StationCard';
import { stationCardTestId } from '@/lib/test-ids';

beforeAll(async () => {
  await initTestI18n();
});

describe('StationCard', () => {
  it('is found and pressed by its station testID', async () => {
    const onPress = jest.fn();
    const { getByTestId } = await render(
      <StationCard
        testID={stationCardTestId('CS-0001')}
        stationId="CS-0001"
        name="Main Street"
        address="1 Main St"
        isOnline
        availableCount={1}
        evseCount={2}
        onPress={onPress}
      />,
    );
    await fireEvent.press(getByTestId('station-card-CS-0001'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('shows the prices, one line each, and no line without any', async () => {
    const card = (prices?: string[]): React.JSX.Element => (
      <StationCard
        testID="card"
        stationId="CS-0001"
        name="Main Street"
        isOnline
        availableCount={1}
        evseCount={2}
        prices={prices}
        onPress={jest.fn()}
      />
    );
    const { getByText, queryByTestId, rerender } = await render(card(['AC: €0.40', 'DC: €0.60']));
    expect(getByText('AC: €0.40')).toBeTruthy();
    expect(getByText('DC: €0.60')).toBeTruthy();
    await rerender(card());
    expect(queryByTestId('card-prices')).toBeNull();
  });

  it('is announced as a button', async () => {
    const { getByTestId } = await render(
      <StationCard
        testID={stationCardTestId('CS-0002')}
        stationId="CS-0001"
        name="Main Street"
        address={null}
        isOnline
        availableCount={1}
        evseCount={2}
        onPress={jest.fn()}
      />,
    );
    expect(getByTestId('station-card-CS-0002').props.accessibilityRole).toBe('button');
  });

  it.each([
    { driver: { distanceUnit: 'km' }, shown: '12.3 km' },
    { driver: { distanceUnit: 'miles' }, shown: '7.6 mi' },
    { driver: null, shown: '12.3 km' },
  ])('shows the distance as $shown for $driver', async ({ driver, shown }) => {
    mockAuth.driver = driver;
    const { getByText } = await render(
      <StationCard
        stationId="CS-0001"
        name="Main Street"
        isOnline
        availableCount={1}
        evseCount={2}
        distanceKm={12.3}
        onPress={jest.fn()}
      />,
    );
    expect(getByText(shown)).toBeTruthy();
  });
});
