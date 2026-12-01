// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { invitationBillingText } from '../fleet-invitations';

// Echoes the key and its fleet so each branch shows which sentence it picked.
const t = (key: string, options?: Record<string, unknown>): string =>
  options?.fleet != null ? `${key}:${String(options.fleet)}` : key;

describe('invitationBillingText', () => {
  it('says the driver pays by card for a card fleet', () => {
    expect(invitationBillingText({ mode: 'card', fleetName: null, invoicedTo: null }, t)).toBe(
      'fleetInvitations.billingCard',
    );
  });

  it('says card for an account billing without a fleet name', () => {
    expect(
      invitationBillingText({ mode: 'account', fleetName: null, invoicedTo: 'fleet' }, t),
    ).toBe('fleetInvitations.billingCard');
  });

  it('names the fleet that pays the sessions', () => {
    expect(
      invitationBillingText({ mode: 'account', fleetName: 'Acme', invoicedTo: 'fleet' }, t),
    ).toBe('fleetInvitations.billingFleet:Acme');
    expect(invitationBillingText({ mode: 'account', fleetName: 'Acme', invoicedTo: null }, t)).toBe(
      'fleetInvitations.billingFleet:Acme',
    );
  });

  it('names the fleet that invoices the member', () => {
    expect(
      invitationBillingText({ mode: 'account', fleetName: 'Acme', invoicedTo: 'member' }, t),
    ).toBe('fleetInvitations.billingMember:Acme');
  });
});
