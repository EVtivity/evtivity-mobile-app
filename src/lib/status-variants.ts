// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { driverTone, statusesOf, type DriverTone } from './record-status.generated';
import type { PaymentStatus } from '@/lib/types';

// The colors come from the CSMS (`record-status.generated.ts`), the same as in the web portal.

export type BadgeVariant = DriverTone;

export function isPaymentStatus(status: string): status is PaymentStatus {
  return statusesOf('payment').includes(status);
}

export const paymentStatusVariant = (status: string): BadgeVariant => driverTone('payment', status);
export const reservationStatusVariant = (status: string): BadgeVariant =>
  // An older server has its own word for a reservation the system cancelled.
  driverTone('reservation', status === 'system_cancelled' ? 'cancelled' : status);
export const supportCaseStatusVariant = (status: string): BadgeVariant =>
  driverTone('supportCase', status);
export const invoiceStatusVariant = (status: string): BadgeVariant => driverTone('invoice', status);
