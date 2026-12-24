// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

const mockBack: (() => boolean)[] = [];
const mockFocused = { current: true };

jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui/Button', () => ({
  Button: (jest.requireActual('@/test-utils/ui-mock') as { uiMock: { Button: unknown } }).uiMock
    .Button,
}));
jest.mock('@/lib/use-screen-query', () => ({ useScreenFocused: () => mockFocused.current }));

import React from 'react';
import { BackHandler, Pressable, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ConfirmProvider, useConfirm } from '@/components/ui/ConfirmDialog';
import { PortalHost } from '@/components/ui/Portal';
import { Sheet } from '@/components/ui/Sheet';
import { initTestI18n } from '@/test-utils/i18n';

beforeAll(initTestI18n);
beforeEach(() => {
  mockBack.length = 0;
  mockFocused.current = true;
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

const answer = jest.fn();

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
