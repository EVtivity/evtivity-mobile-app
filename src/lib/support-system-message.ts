// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { TFunction } from 'i18next';

// The server stores these notes of a support case as English sentences
// (`@evtivity/lib/support-system-message` in the CSMS repo).
const TEXT_KEYS = new Map([
  ['Closed by the driver', 'support.system.driverClosed'],
  ['Reopened by the driver', 'support.system.driverReopened'],
]);

/** A system message of a support case in the reader's language; any other text as it is stored. */
export function supportSystemMessageLabel(t: TFunction, body: string): string {
  const key = TEXT_KEYS.get(body);
  return key == null ? body : t(key);
}
