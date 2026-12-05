// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Account > Legal Information: each active document with a published version,
// in the operator's order, with its name, version and date, the driver's own
// answer and the full text from GET /v1/portal/legal.

const mockGet = jest.fn();

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: { get: (...args: unknown[]) => mockGet(...args) },
}));
jest.mock('@/lib/i18n', () => ({ currentAppLanguage: () => 'en' }));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ui', () => require('@/test-utils/ui-mock').uiMock);

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initTestI18n } from '@/test-utils/i18n';
import { ApiError } from '@/lib/api';
import type { DriverLegal } from '@/lib/legal';
import LegalInformationScreen from '../../../app/(tabs)/account/legal';

const legal: DriverLegal = {
  documents: [
    {
      key: 'terms_of_service',
      name: 'Terms of Service',
      system: true,
      requirement: 'accept',
      current: {
        id: 'ldv_t2',
        number: 2,
        publishedAt: '2026-12-01T12:00:00Z',
        html: '<p>Terms text</p>',
      },
      acceptance: {
        versionId: 'ldv_t2',
        versionNumber: 2,
        kind: 'accepted',
        acceptedAt: '2026-12-02T12:00:00Z',
      },
      owed: false,
    },
    {
      key: 'privacy_policy',
      name: 'Privacy Policy',
      system: true,
      requirement: 'acknowledge',
      current: {
        id: 'ldv_p1',
        number: 1,
        publishedAt: '2026-11-01T12:00:00Z',
        html: '<p>Privacy text</p>',
      },
      acceptance: null,
      owed: false,
    },
  ],
  owed: [],
};

const clients: QueryClient[] = [];

async function renderScreen(): Promise<void> {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <LegalInformationScreen />
    </QueryClientProvider>,
  );
}

beforeAll(async () => {
  await initTestI18n();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(legal);
});

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

it('lists each document with its version, date and the driver answer', async () => {
  await renderScreen();
  expect(await screen.findByText('Version 2, published Dec 1, 2026')).toBeTruthy();
  expect(mockGet).toHaveBeenCalledWith('/v1/portal/legal?lang=en');
  expect(screen.getByText('You accepted version 2 on Dec 2, 2026')).toBeTruthy();
  expect(screen.getByText('Version 1, published Nov 1, 2026')).toBeTruthy();
  expect(screen.getByText('Not answered')).toBeTruthy();
});

it('lists every active document in the API order with the name the API gives', async () => {
  mockGet.mockResolvedValue({
    documents: [
      legal.documents[1]!,
      {
        key: 'house_rules',
        name: 'Charging House Rules',
        system: false,
        requirement: 'none',
        current: {
          id: 'ldv_h1',
          number: 1,
          publishedAt: '2026-12-03T12:00:00Z',
          html: '<p>House rules text</p>',
        },
        acceptance: null,
        owed: false,
      },
      // Not published yet: not listed.
      {
        key: 'parking',
        name: 'Parking Rules',
        system: false,
        requirement: 'none',
        current: null,
        acceptance: null,
        owed: false,
      },
      legal.documents[0]!,
    ],
    owed: [],
  } satisfies DriverLegal);
  await renderScreen();
  expect(await screen.findByText('Charging House Rules')).toBeTruthy();
  expect(screen.getAllByTestId(/^legal-info-toggle-/).map((el) => el.props.testID)).toEqual([
    'legal-info-toggle-privacy_policy',
    'legal-info-toggle-house_rules',
    'legal-info-toggle-terms_of_service',
  ]);
  expect(screen.queryByText('Parking Rules')).toBeNull();
  expect(screen.getByText('Version 1, published Dec 3, 2026')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('legal-info-toggle-house_rules'));
  expect(screen.getByText('House rules text')).toBeTruthy();
});

it('shows and hides the full text', async () => {
  await renderScreen();
  expect(screen.queryByText('Terms text')).toBeNull();
  await fireEvent.press(await screen.findByTestId('legal-info-toggle-terms_of_service'));
  expect(screen.getByText('Terms text')).toBeTruthy();
  await fireEvent.press(screen.getByText('Hide the full text'));
  expect(screen.queryByText('Terms text')).toBeNull();
});

it('says when nothing is published', async () => {
  mockGet.mockResolvedValue({
    documents: legal.documents.map((d) => ({ ...d, current: null })),
    owed: [],
  });
  await renderScreen();
  expect(await screen.findByText('No legal documents are published yet.')).toBeTruthy();
});

it('names a read failure and retries', async () => {
  mockGet.mockRejectedValueOnce(
    new ApiError(503, { error: 'x', code: 'LEGAL_ACCEPTANCE_UNAVAILABLE' }),
  );
  await renderScreen();
  expect(
    await screen.findByText('The legal documents cannot be checked right now. Try again shortly.'),
  ).toBeTruthy();
  await fireEvent.press(screen.getByTestId('legal-info-retry'));
  expect(await screen.findByText('Version 2, published Dec 1, 2026')).toBeTruthy();
});
