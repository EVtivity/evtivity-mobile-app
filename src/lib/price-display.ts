// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { uiLocale } from '@/lib/format';
import { formatTaxRatePercent as taxRatePercent } from './price-basis.generated';

// Whether prices shown to the driver include tax. The rules come from the CSMS. The app does no
// other tax math: session net amounts, tax amounts and rates come from the API.
export {
  costContainsTax,
  priceForDisplay,
  resolvePriceDisplay,
  resolveTaxBasis,
  type PriceDisplay,
  type TaxBasis,
} from './price-basis.generated';

/** A tax rate (0.19) as a percentage number in the language of the app: "19", "7,5". */
export function formatTaxRatePercent(taxRate: number, locale: string = uiLocale()): string {
  return taxRatePercent(taxRate, locale);
}
