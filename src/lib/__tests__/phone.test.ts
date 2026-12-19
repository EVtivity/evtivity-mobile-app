// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import {
  canonicalPhone,
  formatPhoneAsTyped,
  formatPhoneForField,
  normalizeE164,
  phoneForCountry,
} from '@/lib/phone.generated';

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

describe('normalizeE164', () => {
  it('reads 10 digits, or 11 starting with 1, as North American and keeps the rest', () => {
    expect(normalizeE164('(555) 123-4567')).toBe('+15551234567');
    expect(normalizeE164('1 555 123 4567')).toBe('+15551234567');
    expect(normalizeE164('+49 30 1234567')).toBe('+49301234567');
    expect(normalizeE164('12345')).toBe('12345');
  });
});

describe('empty input', () => {
  it('gives no number and keeps an empty field as typed', () => {
    expect(canonicalPhone('  ')).toBeNull();
    expect(phoneForCountry('  ', 'DE')).toBeNull();
    expect(formatPhoneAsTyped('  ', 'DE')).toBe('  ');
    expect(formatPhoneForField('', 'DE')).toBe('');
  });
});
