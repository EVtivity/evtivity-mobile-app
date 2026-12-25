// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Activity and the session screen show the estimated distance in the driver's unit.

const mockAuth: { driver: { distanceUnit: string } } = { driver: { distanceUnit: 'miles' } };

jest.mock('@/lib/auth', () => ({
  useAuth: (select: (s: typeof mockAuth) => unknown) => select(mockAuth),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'ses_1' }),
  Redirect: (): null => null,
}));

jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: { View: RN.View },
    Easing: { inOut: () => undefined, ease: undefined },
    useAnimatedStyle: () => ({}),
    useSharedValue: () => ({ get: () => 1, set: () => undefined }),
    withRepeat: () => 1,
    withTiming: () => 1,
  };
});

jest.mock('@shopify/flash-list', () => ({
  FlashList: ({ ListHeaderComponent }: { ListHeaderComponent: React.ReactNode }) =>
    ListHeaderComponent,
}));

jest.mock('@/components/icons', () => new Proxy({ __esModule: true }, { get: () => () => null }));

jest.mock('@/components/ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  const Box = ({ children }: { children?: React.ReactNode }) =>
    React.createElement(RN.View, null, children);
  const Nothing = (): null => null;
  return {
    Text: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(RN.Text, null, children),
    Segmented: ({
      segments,
      onChange,
    }: {
      segments: { value: string; label: string }[];
      onChange: (value: string) => void;
    }) =>
      segments.map((o) =>
        React.createElement(
          RN.Pressable,
          { key: o.value, onPress: () => onChange(o.value) },
          React.createElement(RN.Text, null, o.label),
        ),
      ),
    Screen: Box,
    ScreenBackground: Box,
    Card: Box,
    Badge: Box,
    Sheet: Nothing,
    Spinner: Nothing,
    EmptyState: Nothing,
    Button: Nothing,
    Metric: Nothing,
    ListRow: Nothing,
    BackButton: Nothing,
    useToast: () => ({ show: jest.fn() }),
    useApiErrorToast: () => jest.fn(),
    useConfirm: () => jest.fn(),
  };
});

jest.mock('@/components/AppHeader', () => ({ AppHeader: (): null => null }));
jest.mock('@/components/SessionRow', () => ({ SessionRow: (): null => null }));
jest.mock('@/components/charts/SessionCharts', () => ({ SessionCharts: (): null => null }));
jest.mock('@/components/SessionVehicleIdCard', () => ({
  SessionVehicleIdCard: (): null => null,
}));
jest.mock('@/components/SessionCostRows', () => ({
  DetailRow: (): null => null,
  SessionCostRows: (): null => null,
}));
jest.mock('@/features/price-display', () => ({ usePriceDisplay: () => 'net' }));
jest.mock('@/features/app-info', () => ({
  useSupportEnabled: () => false,
  useFeatures: () => ({ data: undefined }),
}));
jest.mock('@/features/account', () => ({ useVehicles: () => ({ data: [] }) }));
jest.mock('@/lib/haptics', () => ({ notifyError: jest.fn() }));
jest.mock('@/lib/use-charging-point-path', () => ({ useChargingPointPath: () => () => '' }));

jest.mock('@/features/sessions', () => {
  const query = (data: unknown) => ({ data, isLoading: false, isError: false, refetch: jest.fn() });
  const summary = { totalCostCents: 0, currency: 'USD', totalEnergyWh: 10_000 };
  return {
    useSessionsByMonth: () => query([]),
    useMonthlySummary: () => query(summary),
    useMonthlySummaries: (months: string[]) => months.map(() => query(summary)),
    useSession: () =>
      query({
        id: 'ses_1',
        status: 'completed',
        currency: 'USD',
        startedAt: '2026-01-01T10:00:00Z',
        endedAt: '2026-01-01T11:00:00Z',
        energyDeliveredWh: 10_000,
        vehicle: { make: 'Acme', model: 'One', year: null, efficiencyMiPerKwh: 4 },
      }),
    useStopSession: () => ({ mutate: jest.fn() }),
    useSetSessionVehicle: () => ({ mutate: jest.fn() }),
    useSessionPowerHistory: () => query([]),
    useSessionEnergyHistory: () => query([]),
  };
});

import type React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import ActivityScreen from '../../../app/(tabs)/activity';
import SessionScreen from '../../../app/(tabs)/session/[id]';

describe.each([
  { unit: 'miles', month: '35 mi', session: '40 mi' },
  { unit: 'km', month: '56 km', session: '64 km' },
])('distance unit $unit', ({ unit, month, session }) => {
  beforeEach(() => {
    mockAuth.driver.distanceUnit = unit;
  });

  it('shows the month distance on Activity', async () => {
    await render(<ActivityScreen />);
    await fireEvent.press(screen.getByText('activity.distance'));
    expect(screen.getByText(month)).toBeTruthy();
  });

  it('shows the session distance at the efficiency of the vehicle', async () => {
    await render(<SessionScreen />);
    expect(screen.getByText(session)).toBeTruthy();
  });
});
