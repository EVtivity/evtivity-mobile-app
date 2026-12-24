// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { TFunction } from 'i18next';

interface CreditCard {
  cardBrand: string | null;
  cardLast4: string | null;
}

/** "Visa •••• 4242", the brand as printed on the credit card. */
export function creditCardLabel(card: CreditCard, t: TFunction): string {
  const brand = card.cardBrand;
  const name =
    brand != null && brand !== ''
      ? brand.charAt(0).toUpperCase() + brand.slice(1)
      : t('charge.creditCard');
  return card.cardLast4 != null ? `${name} •••• ${card.cardLast4}` : name;
}
