// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { PaymentStatus } from '@/lib/types';

export type BadgeVariant = 'success' | 'secondary' | 'warning' | 'destructive' | 'info';

const PAYMENT_STATUSES: ReadonlySet<string> = new Set<PaymentStatus>([
  'pending',
  'pre_authorized',
  'captured',
  'partially_refunded',
  'refunded',
  'failed',
  'cancelled',
]);

export function isPaymentStatus(status: string): status is PaymentStatus {
  return PAYMENT_STATUSES.has(status);
}

// Session payment status -> Badge variant. Values outside PaymentStatus (an API
// newer than the app) fall back to secondary. The Record is exhaustive, so a new
// PaymentStatus member fails the typecheck until it gets a variant.
const PAYMENT_STATUS_VARIANTS: Record<PaymentStatus, BadgeVariant> = {
  pending: 'info',
  pre_authorized: 'info',
  captured: 'success',
  partially_refunded: 'warning',
  refunded: 'warning',
  failed: 'destructive',
  cancelled: 'secondary',
};

export function paymentStatusVariant(status: string): BadgeVariant {
  return isPaymentStatus(status) ? PAYMENT_STATUS_VARIANTS[status] : 'secondary';
}

// Reservation status -> Badge variant. Shared by the reservation list and detail.
export function reservationStatusVariant(status: string): BadgeVariant {
  switch (status) {
    case 'active':
    case 'in_use':
      return 'success';
    case 'scheduled':
      return 'info';
    case 'used':
      return 'secondary';
    case 'cancelled':
    case 'system_cancelled':
      return 'destructive';
    case 'expired':
      return 'warning';
    default:
      return 'secondary';
  }
}

// Support case status -> Badge variant. Shared by the support list and detail.
// Amber is reserved for the one state that needs the driver's action
// (waiting_on_driver); in_progress is neutral, resolved is positive.
export function supportCaseStatusVariant(status: string): BadgeVariant {
  switch (status) {
    case 'open':
      return 'info';
    case 'in_progress':
      return 'info';
    case 'ai_assist':
      return 'info';
    case 'waiting_on_driver':
      return 'warning';
    case 'resolved':
      return 'success';
    case 'closed':
      return 'secondary';
    default:
      return 'secondary';
  }
}
