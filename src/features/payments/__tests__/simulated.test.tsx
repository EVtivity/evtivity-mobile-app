// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The card form of the test provider: it looks like a real one, and a number that
// is no test card never leaves the phone.

const mockPost = jest.fn();

jest.mock('@/lib/api', () => ({
  api: { post: (...args: unknown[]) => mockPost(...args) },
  ApiError: class ApiError extends Error {},
}));
jest.mock('@/components/ui', () => {
  const { Pressable, Text, TextInput, View } = jest.requireActual('react-native');
  return {
    Text,
    Sheet: ({ title, children }: { title: string; children: unknown }) => (
      <View>
        <Text>{title}</Text>
        {children}
      </View>
    ),
    Button: ({ title, ...props }: { title: string }) => (
      <Pressable {...props}>
        <Text>{title}</Text>
      </Pressable>
    ),
    Field: ({ label, error, ...props }: { label: string; error?: string }) => (
      <View>
        <Text>{label}</Text>
        <TextInput {...props} />
        {error != null ? <Text>{error}</Text> : null}
      </View>
    ),
  };
});
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { simulatedModule } from '../providers/simulated';
import type { AddCardResult } from '../registry';

const CONFIG = { provider: 'simulated' };
const SESSION = {
  provider: 'simulated',
  customerId: 'cus_sim_1',
  testCards: [
    { number: '4242424242424242', label: 'Approve (Visa)', scenario: 'approve' },
    { number: '4000002500003155', label: 'Requires authentication', scenario: 'action' },
  ],
};

let result: Promise<AddCardResult>;

/** Opens the card form and types a card into it. */
async function openForm(number: string, expiry = '1299', cvc = '123'): Promise<void> {
  const Provider = simulatedModule.Provider!;
  const Overlay = simulatedModule.Overlay!;
  const handle: { addCard: (() => Promise<AddCardResult>) | null } = { addCard: null };
  function Harness(): null {
    handle.addCard = simulatedModule.useAddCard(CONFIG);
    return null;
  }
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <Provider config={CONFIG}>
        <Harness />
        <Overlay />
      </Provider>
    </QueryClientProvider>,
  );
  await act(async () => {
    result = handle.addCard!();
    await Promise.resolve();
  });
  expect(await screen.findByText('payments.addCard')).toBeTruthy();
  for (const id of ['card-number', 'card-expiry', 'card-cvc']) {
    expect(screen.getByTestId(id).props.value).toBe('');
  }
  await act(async () => {
    fireEvent.changeText(screen.getByTestId('card-number'), number);
    fireEvent.changeText(screen.getByTestId('card-expiry'), expiry);
    fireEvent.changeText(screen.getByTestId('card-cvc'), cvc);
  });
}

async function press(id: string): Promise<void> {
  await act(async () => {
    fireEvent.press(screen.getByTestId(id));
    await Promise.resolve();
  });
}

const submits = (): unknown[] =>
  mockPost.mock.calls
    .filter(([path]) => String(path).endsWith('/setup/submit'))
    .map(([, body]) => (body as { payload: unknown }).payload);

beforeEach(() => {
  mockPost.mockReset();
  mockPost.mockImplementation(async (path: string) =>
    path.endsWith('/setup-intent')
      ? { provider: 'simulated', customerId: 'cus_sim_1', session: SESSION }
      : { status: 'saved', method: { id: 1 } },
  );
});

describe('simulated card form', () => {
  it('saves a typed test card and sends its number only', async () => {
    await openForm('4242424242424242');
    await press('card-save');
    await expect(result).resolves.toBe('added');
    expect(submits()).toEqual([{ testCard: '4242424242424242' }]);
  });

  it('declines a card that is no test card and never sends it', async () => {
    await openForm('4012888888881881');
    await press('card-save');
    expect(screen.getByText('payments.cardDeclined')).toBeTruthy();
    expect(submits()).toEqual([]);
  });

  it('shows an error on each field that is not valid', async () => {
    await openForm('4242', '0120', '1');
    await press('card-save');
    for (const key of ['cardNumberInvalid', 'expiryInvalid', 'cvcInvalid']) {
      expect(screen.getByText(`payments.${key}`)).toBeTruthy();
    }
    expect(submits()).toEqual([]);
  });

  it('asks for the confirmation of a card that requires authentication', async () => {
    mockPost.mockImplementation(async (path: string) => {
      if (path.endsWith('/setup-intent')) return { provider: 'simulated', session: SESSION };
      if (path.endsWith('/setup/submit')) {
        return {
          status: 'action_required',
          action: {
            provider: 'simulated',
            data: { challenge: 'method_setup', methodId: 'pm_sim_action' },
          },
        };
      }
      return { status: 'saved', method: { id: 1 } };
    });
    await openForm('4000002500003155');
    await press('card-save');
    await waitFor(() => expect(screen.getByTestId('simulated-challenge-approve')).toBeTruthy());
    await press('simulated-challenge-approve');
    await expect(result).resolves.toBe('added');
  });
});
