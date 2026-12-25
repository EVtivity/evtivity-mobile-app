// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The app has one sentence per reason (`sessionEndReason.<reason>`), so a raw
// OCPP or CSMS reason never reaches a driver.

import { sessionEndReason, type SessionEndReason } from './session-end-reason.generated';

export { sessionEndReason };

/** Something went wrong at the charger, so the car may not be charged. */
export function endedByFault(reason: SessionEndReason | null): boolean {
  return reason === 'fault' || reason === 'power_loss' || reason === 'emergency_stop';
}
