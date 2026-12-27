// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The app has one sentence per reason (`sessionEndReason.<reason>`), so a raw
// OCPP or CSMS reason never reaches a driver.

export { endedByFault, sessionEndReason } from './session-end-reason.generated';
