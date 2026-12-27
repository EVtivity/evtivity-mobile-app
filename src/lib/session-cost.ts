// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { TFunction } from 'i18next';
import { formatCurrency } from './format';
import {
  isUnchargedSession,
  sessionDisplayCostCents,
  type SessionCostFields,
} from './session-cost.generated';

/** The cost a session shows, or null when it has none to show. The rule comes from the CSMS. */
export const sessionCostCents = sessionDisplayCostCents;

/** The cost in words: the amount, Free, or Not Charged for a failed session that cost nothing. */
export function sessionCostText(
  session: SessionCostFields & {
    currency: string;
    /** Free charging, as opposed to a session that has cost nothing yet. */
    isFree?: boolean;
  },
  t: TFunction,
): string {
  if (isUnchargedSession(session)) return t('common.notCharged');
  const cents = sessionCostCents(session);
  // A session without a tariff has no cost at all.
  if ((cents ?? 0) === 0 && session.isFree === true) return t('charge.pricingFree');
  return formatCurrency(cents, session.currency);
}
