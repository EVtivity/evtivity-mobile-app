// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { evseDisplayStatus, isPortBusy, type SelectableEvse } from './status';

/**
 * Why no start is offered at a port, as a text key, or null when the driver can
 * start. `sessions` says what the app knows of the driver's own sessions: a busy
 * port is called in use only with a fresh answer, since it may be busy with the
 * driver's own session.
 */
export function portRefusalKey(
  evse: SelectableEvse,
  { selectable, sessions }: { selectable: boolean; sessions: 'known' | 'asking' | 'unknown' },
): string | null {
  if (selectable) return null;
  if (evse.reserved && !evse.reservedByMe) return 'errors.CONNECTOR_RESERVED';
  if (!isPortBusy(evseDisplayStatus(evse)) || sessions === 'unknown') {
    return 'errors.CONNECTOR_NOT_AVAILABLE';
  }
  return sessions === 'known' ? 'charge.portInUse' : 'charge.checkStatus';
}
