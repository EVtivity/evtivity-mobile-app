// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

const mockRouter = { canGoBack: jest.fn(), back: jest.fn(), navigate: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/components/icons', () => new Proxy({}, { get: () => () => null }));

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { BackButton } from '@/components/ui/BackButton';
import { initTestI18n } from '@/test-utils/i18n';

beforeAll(initTestI18n);
beforeEach(() => jest.clearAllMocks());

it('goes back to the screen before', async () => {
  mockRouter.canGoBack.mockReturnValue(true);
  await render(<BackButton fallbackHref="/charge" />);
  await fireEvent.press(screen.getByTestId('back-button'));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(mockRouter.navigate).not.toHaveBeenCalled();
});

it.each([
  [undefined, '/(tabs)'],
  ['/charge' as const, '/charge'],
])('leads on when a link opened the app here (%s)', async (fallbackHref, to) => {
  mockRouter.canGoBack.mockReturnValue(false);
  await render(<BackButton {...(fallbackHref != null ? { fallbackHref } : {})} />);
  await fireEvent.press(screen.getByTestId('back-button'));
  expect(mockRouter.navigate).toHaveBeenCalledWith(to);
  expect(mockRouter.back).not.toHaveBeenCalled();
});
