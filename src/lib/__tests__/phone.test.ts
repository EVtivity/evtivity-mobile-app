// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { formatPhoneAsTyped, formatPhoneForField, phoneForCountry } from '@/lib/phone.generated';

// The generated copy of the CSMS @evtivity/lib/phone rules.
describe('phone number rules', () => {
  it('gives a national number the company country code', () => {
    expect(phoneForCountry('(201) 555-0123', 'US')).toBe('+12015550123');
    expect(phoneForCountry('030 1234567', 'DE')).toBe('+49301234567');
    expect(phoneForCountry('020 7946 0958', 'GB')).toBe('+442079460958');
  });

  it('keeps a number that carries its country code and refuses an invalid one', () => {
    expect(phoneForCountry('+44 20 7946 0958', 'DE')).toBe('+442079460958');
    expect(phoneForCountry('123-123-1231', 'US')).toBeNull();
  });

  it('formats the field for the company country', () => {
    expect(formatPhoneAsTyped('2015550123', 'US')).toBe('(201) 555-0123');
    expect(formatPhoneForField('030 1234567', 'DE')).toBe('+49 30 1234567');
    expect(formatPhoneForField('+49 30 1234567', 'GB')).toBe('+49 30 1234567');
    expect(formatPhoneForField('123-123-1231', 'US')).toBe('123-123-1231');
  });
});
