// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import {
  formatCardNumber,
  formatExpiry,
  isCardNumber,
  isOpenExpiry,
  parseSimulatedChallenge,
  parseSimulatedTestCards,
} from '@/lib/simulated-cards';

describe('parseSimulatedTestCards', () => {
  it('returns the well-formed cards and drops extra fields', () => {
    expect(
      parseSimulatedTestCards({
        provider: 'simulated',
        testCards: [
          { number: '4242424242424242', label: 'Approve (Visa)', scenario: 'approve', x: 1 },
          { number: '4000002500003155', label: 'Requires authentication', scenario: 'action' },
        ],
      }),
    ).toEqual([
      { number: '4242424242424242', label: 'Approve (Visa)', scenario: 'approve' },
      { number: '4000002500003155', label: 'Requires authentication', scenario: 'action' },
    ]);
  });

  it('drops malformed entries', () => {
    expect(
      parseSimulatedTestCards({
        provider: 'simulated',
        testCards: [
          null,
          '4242',
          { number: '', label: 'x', scenario: 'approve' },
          { number: '4242424242424242', label: 1, scenario: 'approve' },
          { number: '4242424242424242', label: 'x', scenario: null },
          { number: 4242, label: 'x', scenario: 'approve' },
        ],
      }),
    ).toEqual([]);
  });

  it('is empty when the config has no card list', () => {
    expect(parseSimulatedTestCards({ provider: 'simulated' })).toEqual([]);
    expect(parseSimulatedTestCards({ provider: 'simulated', testCards: 'x' })).toEqual([]);
  });
});

describe('card form values', () => {
  it('groups the number in blocks of four and drops other characters', () => {
    expect(formatCardNumber('4242424242424242')).toBe('4242 4242 4242 4242');
    expect(formatCardNumber('4242-42a')).toBe('4242 42');
    expect(formatCardNumber('1'.repeat(25)).replace(/ /g, '')).toHaveLength(19);
  });

  it('formats a typed expiration date', () => {
    expect(formatExpiry('5')).toBe('05');
    expect(formatExpiry('12')).toBe('12');
    expect(formatExpiry('123')).toBe('12 / 3');
    expect(formatExpiry('12 / 345')).toBe('12 / 34');
  });

  it('checks the length and the check digit of a card number', () => {
    expect(isCardNumber('4242424242424242')).toBe(true);
    expect(isCardNumber('378282246310005')).toBe(true);
    expect(isCardNumber('4242424242424241')).toBe(false);
    expect(isCardNumber('424242424242')).toBe(false);
  });

  it('accepts an expiration date until the end of its month', () => {
    const now = new Date(2026, 11, 23);
    expect(isOpenExpiry('12 / 26', now)).toBe(true);
    expect(isOpenExpiry('11 / 26', now)).toBe(false);
    expect(isOpenExpiry('13 / 27', now)).toBe(false);
    expect(isOpenExpiry('12 / 2', now)).toBe(false);
  });
});

describe('parseSimulatedChallenge', () => {
  it('returns the method id of a card setup challenge', () => {
    expect(
      parseSimulatedChallenge({
        provider: 'simulated',
        data: { challenge: 'method_setup', methodId: 'sim_pm_action_3155_abc' },
      }),
    ).toEqual({ methodId: 'sim_pm_action_3155_abc' });
  });

  it('is null for another provider', () => {
    expect(
      parseSimulatedChallenge({
        provider: 'stripe',
        data: { challenge: 'method_setup', methodId: 'pm_1' },
      }),
    ).toBeNull();
  });

  it('is null for missing or malformed data', () => {
    expect(parseSimulatedChallenge({ provider: 'simulated', data: null })).toBeNull();
    expect(parseSimulatedChallenge({ provider: 'simulated', data: 'x' })).toBeNull();
    expect(
      parseSimulatedChallenge({
        provider: 'simulated',
        data: { challenge: 'hold', methodId: 'm' },
      }),
    ).toBeNull();
    expect(
      parseSimulatedChallenge({
        provider: 'simulated',
        data: { challenge: 'method_setup', methodId: '' },
      }),
    ).toBeNull();
    expect(
      parseSimulatedChallenge({ provider: 'simulated', data: { challenge: 'method_setup' } }),
    ).toBeNull();
  });
});
