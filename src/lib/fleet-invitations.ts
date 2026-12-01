// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Fleet invitations addressed to the driver (GET /v1/portal/fleet-invitations).
// The driver accepts or declines each one, as in the driver portal.

/** Who pays the driver's charging after joining the fleet. */
export interface FleetInvitationBilling {
  /** account: charging is billed to a fleet account; card: the driver pays by card. */
  mode: 'account' | 'card';
  /** The fleet the driver is billed to after joining, null for card. */
  fleetName: string | null;
  /** Who gets the invoice of an account session: the fleet, or the driver (member). */
  invoicedTo: 'fleet' | 'member' | null;
}

/** An open invitation, newest first in the list. */
export interface FleetInvitation {
  id: string;
  fleetName: string;
  /** The billing name of the fleet's company, else the fleet name. */
  companyName: string;
  operatorName: string;
  /** Who sent it, null when unknown. */
  inviterName: string | null;
  /** ISO 8601. */
  expiresAt: string;
  billing: FleetInvitationBilling;
}

export type FleetInvitationAction = 'accept' | 'decline';

/** Who pays the driver's charging after joining, as one sentence. */
export function invitationBillingText(
  billing: FleetInvitationBilling,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (billing.mode === 'card' || billing.fleetName == null) {
    return t('fleetInvitations.billingCard');
  }
  return billing.invoicedTo === 'member'
    ? t('fleetInvitations.billingMember', { fleet: billing.fleetName })
    : t('fleetInvitations.billingFleet', { fleet: billing.fleetName });
}
