// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// formatPhoneForField keeps the typed text when the international form of a
// valid number cannot be built (a library reply without a number).

let mockFailFormat = false;
jest.mock('libphonenumber-js', () => {
  const actual = jest.requireActual<typeof import('libphonenumber-js')>('libphonenumber-js');
  return {
    ...actual,
    parsePhoneNumberFromString: (...args: Parameters<typeof actual.parsePhoneNumberFromString>) =>
      mockFailFormat && args.length === 1 && args[0].startsWith('+49')
        ? undefined
        : actual.parsePhoneNumberFromString(...args),
  };
});

import { formatPhoneForField } from '@/lib/phone.generated';

it('keeps the typed text when no international form comes back', () => {
  mockFailFormat = true;
  expect(formatPhoneForField('030 1234567', 'DE')).toBe('030 1234567');
});
