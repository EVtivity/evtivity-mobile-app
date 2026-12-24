// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Pure parsing for the test payment provider ('simulated'). Its setup session
// lists the only card numbers it accepts, each with the outcome it simulates,
// and a card that requires authentication returns a challenge action whose
// result goes back through setup/details.

import type { ClientConfig } from './payment-provider';

export interface SimulatedTestCard {
  number: string;
  label: string;
  scenario: string;
}

function isTestCard(value: unknown): value is SimulatedTestCard {
  if (value == null || typeof value !== 'object') return false;
  const card = value as Record<string, unknown>;
  return (
    typeof card.number === 'string' &&
    card.number.length > 0 &&
    typeof card.label === 'string' &&
    typeof card.scenario === 'string'
  );
}

/** The test cards of a simulated setup session or client config; malformed entries are dropped. */
export function parseSimulatedTestCards(config: ClientConfig): SimulatedTestCard[] {
  const cards = config.testCards;
  if (!Array.isArray(cards)) return [];
  return cards.filter(isTestCard).map(({ number, label, scenario }) => ({
    number,
    label,
    scenario,
  }));
}

/** The digits of a typed value, without spaces or other characters. */
export function digitsOf(value: string): string {
  return value.replace(/\D/g, '');
}

/** Groups a typed card number in blocks of four, at most 19 digits. */
export function formatCardNumber(value: string): string {
  return digitsOf(value)
    .slice(0, 19)
    .replace(/(.{4})(?=.)/g, '$1 ');
}

/** Formats a typed expiration date as `MM / YY`; a first digit above 1 is a month below 10. */
export function formatExpiry(value: string): string {
  let digits = digitsOf(value);
  if (/^[2-9]/.test(digits)) digits = `0${digits}`;
  digits = digits.slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)} / ${digits.slice(2)}` : digits;
}

/** Whether the number has the length and the check digit (Luhn) of a card number. */
export function isCardNumber(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = Number(digits[digits.length - 1 - i]);
    const doubled = i % 2 === 1 ? digit * 2 : digit;
    sum += doubled > 9 ? doubled - 9 : doubled;
  }
  return sum % 10 === 0;
}

/** Whether `MM / YY` is a real month that has not ended yet. */
export function isOpenExpiry(value: string, now: Date = new Date()): boolean {
  const digits = digitsOf(value);
  if (digits.length !== 4) return false;
  const month = Number(digits.slice(0, 2));
  const year = 2000 + Number(digits.slice(2));
  if (month < 1 || month > 12) return false;
  return new Date(year, month, 1) > now;
}

/** The method id of a simulated card setup challenge, or null when the action is not one. */
export function parseSimulatedChallenge(action: {
  provider: string;
  data: unknown;
}): { methodId: string } | null {
  if (action.provider !== 'simulated') return null;
  const data = action.data;
  if (data == null || typeof data !== 'object') return null;
  const { challenge, methodId } = data as Record<string, unknown>;
  if (challenge !== 'method_setup' || typeof methodId !== 'string' || methodId.length === 0) {
    return null;
  }
  return { methodId };
}
