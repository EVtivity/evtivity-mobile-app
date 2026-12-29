// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Making a reservation: the port, the window on the clock of the site, the
// price before it is confirmed, and a lost answer. The real hooks and texts;
// only the API and the place where a message shows are stand-ins.

const mockGet = jest.fn();
const mockGetData = jest.fn();
const mockPost = jest.fn();
const mockBack = jest.fn();
const mockMessages: string[] = [];

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    getData: (...args: unknown[]) => mockGetData(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));
// The payment SDKs of the barrel need their native part.
jest.mock('@/features/payments', () => ({ usePaymentMethods: () => ({ data: [] }) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => null }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack }),
  useLocalSearchParams: () => ({ stationId: 'CS-1' }),
}));
jest.mock('@/features/price-display', () => ({ usePriceDisplay: () => 'gross' }));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ConnectorTile', () => {
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    ConnectorTile: ({
      port,
      disabled,
      onPress,
      note,
    }: {
      note: string | null;
      port: number;
      disabled: boolean;
      onPress: () => void;
    }) => (
      <RN.Pressable testID={`port-${String(port)}`} disabled={disabled} onPress={onPress}>
        <RN.Text>{note}</RN.Text>
      </RN.Pressable>
    ),
  };
});
jest.mock('@/components/ui', () => {
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  const { uiMock } =
    jest.requireActual<typeof import('@/test-utils/ui-mock')>('@/test-utils/ui-mock');
  const { apiErrorMessage } = jest.requireActual<typeof import('@/lib/api')>('@/lib/api');
  const i18next = jest.requireActual<typeof import('i18next')>('i18next');
  const Chip = ({ label, onPress }: { label: string; onPress: () => void }) => (
    <RN.Pressable onPress={onPress}>
      <RN.Text>{label}</RN.Text>
    </RN.Pressable>
  );
  return {
    ...uiMock,
    Chip,
    ChipGroup: ({
      options,
      onSelect,
    }: {
      options: { value: number; label: string }[];
      onSelect: (v: number) => void;
    }) =>
      options.map((o) => <Chip key={o.value} label={o.label} onPress={() => onSelect(o.value)} />),
    useToast: () => ({ show: (text: string) => mockMessages.push(text) }),
    useConfirm:
      () =>
      ({ message }: { message: string }) =>
        Promise.resolve(mockMessages.push(message)),
    useApiErrorToast: () => (err: unknown) =>
      mockMessages.push(apiErrorMessage(err, i18next.t.bind(i18next) as never)),
  };
});

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';
import { LOOKUP_INTERVAL_MS, LOOKUP_MS } from '@/lib/lost-answer';
import { initTestI18n } from '@/test-utils/i18n';
import { FIRST_RENDER_TIMEOUT_MS } from '@/test-utils/timeouts';
import NewReservationScreen from '../../../app/(tabs)/reservations/new';

const NOW = Date.parse('2026-12-24T18:10:00Z');
const lost = new ApiError(0, { code: 'NETWORK_ERROR' });
const CHECKING =
  'The connection was interrupted. The app is finding out what happened to your reservation.';

const evse = (evseId: number, reserved = false): unknown => ({
  evseId,
  reserved,
  reservedByMe: false,
  reservationExpiresAt: reserved ? '2026-12-24T21:10:00Z' : null,
  connectors: [{ connectorId: 1, status: 'available' }],
});
const quoteOf = (grossCents: number): unknown => ({
  currency: 'USD',
  reservationFee: null,
  cancellationFee: { grossCents, taxRate: 0, windowMinutes: 60, dueNow: false },
});

let features: Record<string, unknown>;
let evses: unknown[];
/** The answer to a quote, by the query of the request. */
let quote: (query: URLSearchParams) => Promise<unknown>;
/** The reservations the server has. */
let made: unknown[];

const wait = (ms: number): Promise<void> => act(() => jest.advanceTimersByTimeAsync(ms));

beforeAll(initTestI18n, FIRST_RENDER_TIMEOUT_MS);
beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  jest.clearAllMocks();
  mockMessages.length = 0;
  features = { currency: 'USD', reservationMaxHours: 2 };
  evses = [evse(1)];
  made = [];
  quote = async () => quoteOf(700);
  mockPost.mockResolvedValue({ id: 'r1' });
  mockGetData.mockImplementation(async () => made);
  mockGet.mockImplementation((path: string) => {
    if (path === '/v1/portal/features') {
      return Promise.resolve(features);
    }
    if (path === '/v1/portal/chargers/CS-1') {
      return Promise.resolve({
        timezone: 'Asia/Kolkata',
        isOnline: true,
        maintenance: null,
        evses,
      });
    }
    const [route, query] = path.split('?');
    if (route === '/v1/portal/chargers/CS-1/reservation-quote') {
      return quote(new URLSearchParams(query));
    }
    throw new Error(path);
  });
});
afterEach(() => jest.useRealTimers());

async function open(): Promise<void> {
  await render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <NewReservationScreen />
    </QueryClientProvider>,
  );
  await wait(10);
}
const confirm = async (): Promise<void> => {
  await fireEvent.press(screen.getByTestId('reservation-submit'));
  await wait(10);
};
const sent = (): unknown[] => mockPost.mock.calls.map(([, body]) => body as unknown);

it('makes the reservation of the only port and goes back', async () => {
  await open();
  expect(screen.getByText('Maximum reservation duration is 2 hours.')).toBeTruthy();
  await confirm();
  expect(sent()).toEqual([{ stationId: 'CS-1', evseId: 1, expiresAt: '2026-12-24T19:10:00.010Z' }]);
  expect(mockMessages).toEqual(['Reservation created.']);
  expect(mockBack).toHaveBeenCalled();
});

it('shows the refusal and stays', async () => {
  mockPost.mockRejectedValue(new ApiError(409, { code: 'RESERVATION_CONFLICT' }));
  await open();
  await confirm();
  expect(mockMessages).toEqual([
    'This station is already reserved for that time. Choose another time.',
  ]);
  expect(mockBack).not.toHaveBeenCalled();
});

it('counts on the clock of the site', async () => {
  await open();
  // 18:10 UTC is 11:40 PM at the site: its first start time is midnight there.
  await fireEvent.press(screen.getByText('Schedule'));
  expect(screen.getByText('Times are local time in Kolkata')).toBeTruthy();
  await fireEvent.press(screen.getByText(/^12:30\sAM$/));
  await wait(10);
  await confirm();
  expect(sent()).toEqual([
    {
      stationId: 'CS-1',
      evseId: 1,
      startsAt: '2026-12-24T19:00:00.000Z',
      expiresAt: '2026-12-24T20:00:00.000Z',
    },
  ]);
});

it('asks which port to reserve; a busy one only stands in the way until it is free', async () => {
  // Port 2 is only reserved, until 21:10: it is free from then on, so 21:30 is its first start,
  // also with four hours asked for a port that a car uses.
  evses = [evse(1), evse(2, true), evse(3)];
  features = { ...features, reservationBusyCheckHours: 4 };
  await open();
  await confirm();
  expect(mockPost).not.toHaveBeenCalled();
  expect(screen.getByTestId('port-2')).toBeDisabled();
  expect(screen.getByText('Not free right now. Pick a later start to reserve it.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Schedule'));
  await fireEvent.press(screen.getByText(/^2:30\sAM$/));
  expect(screen.getByTestId('port-2')).toBeDisabled();
  await fireEvent.press(screen.getByText(/^3:00\sAM$/));
  expect(screen.getByTestId('port-2')).toBeEnabled();
  expect(
    screen.getByText('Not free right now, but you can reserve it for the time you chose.'),
  ).toBeTruthy();
  await fireEvent.press(screen.getByTestId('port-2'));
  await wait(10);
  await confirm();
  expect(sent()).toEqual([
    expect.objectContaining({ evseId: 2, startsAt: '2026-12-24T21:30:00.000Z' }),
  ]);
  // Back to now: the port no longer fits, so nothing can be confirmed.
  await fireEvent.press(screen.getByText('Now'));
  await wait(10);
  await confirm();
  expect(mockPost).toHaveBeenCalledTimes(1);
});

it('follows the port while the form is open', async () => {
  await open();
  evses = [evse(1, true)];
  await wait(4_100);
  expect(screen.getByTestId('port-1')).toBeDisabled();
  await confirm();
  expect(mockPost).not.toHaveBeenCalled();
});

describe('the price before it is confirmed', () => {
  it('confirms only with the quote of the chosen port and time', async () => {
    let answer: (q: unknown) => void = () => undefined;
    quote = async (query) =>
      query.has('startsAt') ? new Promise((resolve) => (answer = resolve)) : quoteOf(700);
    await open();
    expect(screen.getByText(/Cancellation fee: \$7\.00/)).toBeTruthy();
    // The price of the window before is still in sight, and confirms nothing.
    await fireEvent.press(screen.getByText('Schedule'));
    await wait(10);
    expect(screen.getByText(/Cancellation fee: \$7\.00/)).toBeTruthy();
    await confirm();
    expect(mockPost).not.toHaveBeenCalled();
    await act(async () => answer(quoteOf(900)));
    await wait(10);
    expect(screen.getByText(/Cancellation fee: \$9\.00/)).toBeTruthy();
    await confirm();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a lost connection', lost],
    ['a port that is gone', new ApiError(404, { code: 'EVSE_NOT_FOUND' })],
  ])('says that the costs could not be loaded on %s and asks again', async (_name, err) => {
    quote = () => Promise.reject(err);
    await open();
    expect(screen.getByText('The costs of this reservation could not be loaded.')).toBeTruthy();
    await confirm();
    expect(mockPost).not.toHaveBeenCalled();
    quote = async () => quoteOf(700);
    await fireEvent.press(screen.getByText('Retry'));
    await wait(10);
    await confirm();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('claims nothing with an older server, which has no quote, and still reserves', async () => {
    quote = () => Promise.reject(new ApiError(404, { code: 'NOT_FOUND' }));
    await open();
    expect(screen.queryByText('What This Reservation Costs')).toBeNull();
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
    await confirm();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });
});

describe('the fees the driver was shown', () => {
  const named = (termsKey: string, grossCents: number): object => ({
    ...(quoteOf(grossCents) as object),
    termsKey,
  });

  it('go with the reservation, and others are asked about first', async () => {
    quote = async () => named('old', 0);
    await open();
    mockPost.mockRejectedValueOnce(
      new ApiError(409, { code: 'RESERVATION_FEES_CHANGED', details: named('new', 756) }),
    );
    await confirm();
    expect(mockMessages).toEqual([
      'The fees changed while you were choosing. Check them and confirm again.',
    ]);
    expect(screen.getByText(/Cancellation fee: \$7\.56/)).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    await confirm();
    expect(sent()).toEqual([
      expect.objectContaining({ agreedTermsKey: 'old' }),
      expect.objectContaining({ agreedTermsKey: 'new' }),
    ]);
    expect(mockBack).toHaveBeenCalled();
  });

  it('are quoted for the whole time that is booked, however long the form was open', async () => {
    evses = [evse(1), evse(2)];
    const lengths: number[] = [];
    quote = async (query) => {
      lengths.push(Date.parse(query.get('expiresAt') ?? '') - Date.now());
      return quoteOf(700);
    };
    await open();
    await wait(45_000);
    await fireEvent.press(screen.getByTestId('port-2'));
    await wait(10);
    expect(lengths).toEqual([3_600_000]);
  });
});

describe('a lost answer', () => {
  const reservation = (body: unknown): unknown => {
    const { stationId, startsAt, expiresAt } = body as Record<string, string>;
    return { id: 'r1', stationOcppId: stationId, status: 'active', startsAt, expiresAt };
  };

  it('finds the reservation it made', async () => {
    mockPost.mockRejectedValue(lost);
    mockGetData.mockRejectedValueOnce(lost);
    await open();
    await confirm();
    expect(mockMessages).toEqual([CHECKING]);
    made = [reservation(sent()[0])];
    await wait(LOOKUP_INTERVAL_MS * 2);
    expect(mockMessages).toEqual([CHECKING, 'Reservation created.']);
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('makes no second reservation when the first one arrives late', async () => {
    mockPost.mockRejectedValue(lost);
    await open();
    await confirm();
    await wait(LOOKUP_MS + LOOKUP_INTERVAL_MS);
    expect(mockMessages[1]).toMatch(/it was probably not made/);
    expect(mockBack).not.toHaveBeenCalled();

    // It did arrive. The driver tries once more, also from a screen opened anew.
    made = [reservation(sent()[0])];
    await screen.unmount();
    await open();
    await confirm();
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockMessages[2]).toBe(
      'Your first try did make the reservation. No second one was made.',
    );
    expect(mockBack).toHaveBeenCalled();
  });

  it('names the first reservation when it is the reason of a refusal', async () => {
    mockPost.mockRejectedValueOnce(lost);
    await open();
    await confirm();
    await wait(LOOKUP_MS + LOOKUP_INTERVAL_MS);
    const first = reservation(sent()[0]);
    mockPost.mockImplementationOnce(async () => {
      made = [first];
      throw new ApiError(409, { code: 'RESERVATION_CONFLICT' });
    });
    await confirm();
    expect(mockMessages.at(-1)).toMatch(/^Your first try did make the reservation/);
  });

  it('says that it does not know while the server cannot be asked', async () => {
    mockPost.mockRejectedValue(lost);
    mockGetData.mockRejectedValue(lost);
    await open();
    await confirm();
    await wait(LOOKUP_MS + LOOKUP_INTERVAL_MS);
    expect(mockMessages[1]).toMatch(/^The app could not find out whether the reservation was made/);
    // Nor does a second try go out before the first one is clear.
    await confirm();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });
});

it('says that new reservations are off instead of showing the form', async () => {
  features = { currency: 'USD', reservationEnabled: false };
  await open();
  expect(
    screen.getByText('New reservations are turned off. Existing ones stay and can be cancelled.'),
  ).toBeTruthy();
  expect(screen.queryByTestId('reservation-submit')).toBeNull();
});
