// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Mirrors @evtivity/lib/session-cost of the CSMS. Keep the rule the same.

import type { TFunction } from 'i18next';
import { formatCurrency } from './format';

interface SessionCostFields {
  status: string;
  currency: string;
  finalCostCents?: number | null;
  currentCostCents?: number | null;
  /** Free charging, as opposed to a session that has cost nothing yet. */
  isFree?: boolean;
}

const endedWrong = (status: string): boolean => status === 'faulted' || status === 'failed';

/**
 * The cost a session shows, or null when it has none to show: the running cost
 * while it charges, else the final cost, 0 for one that failed without a cost.
 */
export function sessionCostCents(session: SessionCostFields): number | null {
  if (session.status === 'active') return session.currentCostCents ?? null;
  return session.finalCostCents ?? (endedWrong(session.status) ? 0 : null);
}

/** The cost in words: the amount, Free, or Not Charged for a failed session that cost nothing. */
export function sessionCostText(session: SessionCostFields, t: TFunction): string {
  const cents = sessionCostCents(session);
  if (cents === 0 && endedWrong(session.status)) return t('common.notCharged');
  // A session without a tariff has no cost at all.
  if ((cents ?? 0) === 0 && session.isFree === true) return t('charge.pricingFree');
  return formatCurrency(cents, session.currency);
}
