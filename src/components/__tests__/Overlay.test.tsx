// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

const mockBack: (() => boolean)[] = [];
const mockFocused = { current: true };
const answer = jest.fn();

// The messages of a sheet: no native worklets under jest.
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const animation = {
    springify: () => animation,
    damping: () => animation,
    duration: () => animation,
  };
  return { __esModule: true, default: { View }, FadeInUp: animation, FadeOutUp: animation };
});
const mockSession = { epoch: 1 as number | null };
jest.mock('@/lib/session', () => ({
  hasSession: () => mockSession.epoch != null,
  sessionEpoch: () => mockSession.epoch,
}));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui/Button', () => ({
  Button: (jest.requireActual('@/test-utils/ui-mock') as { uiMock: { Button: unknown } }).uiMock
    .Button,
}));
jest.mock('@/lib/use-screen-query', () => ({ useScreenFocused: () => mockFocused.current }));

jest.mock('@/lib/auth', () => {
  const { create } = jest.requireActual<typeof import('zustand')>('zustand');
  return { useAuth: create(() => ({ status: 'authenticated', locked: false })) };
});

import React from 'react';
import { BackHandler, Pressable, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ConfirmProvider, useConfirm } from '@/components/ui/ConfirmDialog';
import { PortalHost } from '@/components/ui/Portal';
import { Sheet } from '@/components/ui/Sheet';
import { TOAST_MS, ToastProvider, useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth';
import { initTestI18n } from '@/test-utils/i18n';

beforeAll(initTestI18n);
beforeEach(() => {
  mockSession.epoch = 1;
  mockBack.length = 0;
  mockFocused.current = true;
  answer.mockClear();
  useAuth.setState({ status: 'authenticated', locked: false });
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    mockBack.push(handler as () => boolean);
    return { remove: () => void mockBack.splice(mockBack.indexOf(handler as () => boolean), 1) };
  });
});

/** The Android back button: the handler registered last that answers true wins. */
async function pressBack(): Promise<boolean> {
  let handled = false;
  await act(async () => {
    handled = [...mockBack].reverse().some((handler) => handler());
  });
  return handled;
}

function Page(): React.JSX.Element {
  const [open, setOpen] = React.useState(true);
  const confirm = useConfirm();
  return (
    <Sheet visible={open} onClose={() => setOpen(false)} title="Add RFID Card">
      <Pressable
        testID="ask"
        onPress={() => void confirm({ title: 'Remove it?', destructive: true }).then(answer)}
      >
        <Text>Ask</Text>
      </Pressable>
    </Sheet>
  );
}

const app = (
  <ConfirmProvider>
    <Page />
    <PortalHost />
  </ConfirmProvider>
);

it('closes the dialog on top first, then the sheet, and leaves the page to the next press', async () => {
  await render(app);
  await fireEvent.press(screen.getByTestId('ask'));
  expect(screen.getByText('Remove it?')).toBeTruthy();

  expect(await pressBack()).toBe(true);
  expect(screen.queryByText('Remove it?')).toBeNull();
  expect(answer).toHaveBeenCalledWith(false);
  expect(screen.getByText('Add RFID Card')).toBeTruthy();

  expect(await pressBack()).toBe(true);
  expect(screen.queryByText('Add RFID Card')).toBeNull();
  expect(await pressBack()).toBe(false);
});

it('never shows a sheet over another page', async () => {
  const view = await render(app);
  mockFocused.current = false;
  await view.rerender(
    <ConfirmProvider>
      <Page key="behind" />
      <PortalHost />
    </ConfirmProvider>,
  );
  expect(screen.queryByText('Add RFID Card')).toBeNull();
  expect(mockBack).toEqual([]);
});

it.each([
  ['the app locks', { locked: true }],
  ['the driver is signed out', { status: 'unauthenticated' as const }],
])('answers no and closes the dialog when %s', async (_name, change) => {
  await render(app);
  await fireEvent.press(screen.getByTestId('ask'));
  await act(async () => useAuth.setState(change));
  expect(screen.queryByText('Remove it?')).toBeNull();
  expect(answer).toHaveBeenCalledWith(false);
  // Back in the app, the question does not come again.
  await act(async () => useAuth.setState({ status: 'authenticated', locked: false }));
  expect(screen.queryByText('Remove it?')).toBeNull();
});

it('asks nothing while the app is locked, and one question at a time', async () => {
  await render(app);
  await act(async () => useAuth.setState({ locked: true }));
  await fireEvent.press(screen.getByTestId('ask'));
  expect(screen.queryByText('Remove it?')).toBeNull();
  expect(answer).toHaveBeenCalledWith(false);

  answer.mockClear();
  await act(async () => useAuth.setState({ locked: false }));
  await fireEvent.press(screen.getByTestId('ask'));
  await fireEvent.press(screen.getByTestId('ask'));
  expect(answer).toHaveBeenCalledTimes(1);
  expect(answer).toHaveBeenCalledWith(false);
});

it('takes the sheets of the screens along when the lock replaces them', async () => {
  const view = await render(app);
  expect(screen.getByText('Add RFID Card')).toBeTruthy();
  await view.rerender(
    <ConfirmProvider>
      <PortalHost />
    </ConfirmProvider>,
  );
  expect(screen.queryByText('Add RFID Card')).toBeNull();
});

describe('messages', () => {
  function Form(): React.JSX.Element {
    const [open, setOpen] = React.useState(true);
    const toast = useToast();
    const say = (id: string, press: () => void): React.JSX.Element => (
      <Pressable testID={id} onPress={press}>
        <Text>{id}</Text>
      </Pressable>
    );
    return (
      <Sheet visible={open} onClose={() => setOpen(false)} title="Add RFID Card">
        {say('fail', () => toast.show('Already registered', 'error'))}
        {say('fail-again', () => toast.show('Too short', 'error'))}
        {say('add', () => {
          setOpen(false);
          toast.show('Added', 'success');
        })}
      </Sheet>
    );
  }
  const page = (
    <ToastProvider>
      <Form />
      <PortalHost />
    </ToastProvider>
  );
  const inSheet = (): string[] =>
    screen.queryByTestId('sheet-messages') == null
      ? []
      : ['Already registered', 'Too short', 'Added'].filter((text) => screen.queryByText(text));

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const wait = (ms: number): Promise<void> => act(() => jest.advanceTimersByTimeAsync(ms));

  it('shows the error of a sheet inside it, until the next try or until it closes', async () => {
    await render(page);
    await fireEvent.press(screen.getByTestId('fail'));
    expect(inSheet()).toEqual(['Already registered']);
    await wait(TOAST_MS * 5);
    expect(inSheet()).toEqual(['Already registered']);
    await fireEvent.press(screen.getByTestId('fail-again'));
    expect(inSheet()).toEqual(['Too short']);
    await pressBack();
    expect(screen.queryByText('Too short')).toBeNull();
  });

  it('goes on at the top of the screen when the sheet closes with a message', async () => {
    await render(page);
    await fireEvent.press(screen.getByTestId('add'));
    expect(screen.queryByText('Add RFID Card')).toBeNull();
    expect(screen.queryByTestId('sheet-messages')).toBeNull();
    expect(screen.getByText('Added')).toBeTruthy();
    await wait(TOAST_MS + 1);
    expect(screen.queryByText('Added')).toBeNull();
  });

  it('says nothing for a screen whose session has ended, and goes on after a sign-in', async () => {
    const shows: Record<string, ReturnType<typeof useToast>['show']> = {};
    function Screen({ name }: { name: string }): null {
      const { show } = useToast();
      React.useEffect(() => {
        shows[name] = show;
      }, [name, show]);
      return null;
    }
    mockSession.epoch = null;
    const view = await render(
      <ToastProvider>
        <Screen name="login" />
      </ToastProvider>,
    );
    mockSession.epoch = 1;
    await view.rerender(
      <ToastProvider>
        <Screen name="login" />
        <Screen key="session" name="session" />
      </ToastProvider>,
    );
    // The sign-in screen may say something once the driver is in.
    await act(async () => shows.login?.('9 recovery codes left'));
    expect(screen.getByText('9 recovery codes left')).toBeTruthy();
    mockSession.epoch = 2;
    await act(async () => shows.session?.('Stop is taking longer than expected.', 'error'));
    expect(screen.queryByText('Stop is taking longer than expected.')).toBeNull();
  });
});
