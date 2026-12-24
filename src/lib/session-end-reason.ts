// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Mirrors @evtivity/lib/session-end-reason of the CSMS. Keep both the same.

/**
 * Why a session ended, as a driver understands it. The app has one sentence per
 * value (`sessionEndReason.<value>`), so a raw OCPP or CSMS reason never reaches
 * a driver.
 */
export const SESSION_END_REASONS = [
  'driver',
  'remote',
  'unplugged',
  'vehicle',
  'vehicle_full',
  'limit',
  'payment',
  'not_plugged_in',
  'not_started',
  'power_loss',
  'fault',
  'emergency_stop',
  'operator',
  'charger',
] as const;
export type SessionEndReason = (typeof SESSION_END_REASONS)[number];

/** OCPP 1.6 and 2.1 stop reasons and the reasons the CSMS writes itself. */
const REASONS: Readonly<Record<string, SessionEndReason>> = {
  Local: 'driver',
  MasterPass: 'operator',
  Remote: 'remote',
  EVDisconnected: 'unplugged',
  UnlockCommand: 'unplugged',
  StoppedByEV: 'vehicle',
  ReqEnergyTransferRejected: 'vehicle',
  SOCLimitReached: 'vehicle_full',
  EnergyLimitReached: 'limit',
  TimeLimitReached: 'limit',
  LocalOutOfCredit: 'limit',
  GuestHoldExhausted: 'limit',
  PrepaidCreditExhausted: 'limit',
  AccountCreditLimit: 'limit',
  CardMonthlyLimit: 'limit',
  PaymentFailed: 'payment',
  PreAuthDeclined: 'payment',
  PaymentProviderUnavailable: 'payment',
  MissingPaymentMethod: 'payment',
  GuestPaymentNotAuthorized: 'payment',
  EVConnectTimeout: 'not_plugged_in',
  Timeout: 'not_plugged_in',
  RemoteStartTimeout: 'not_started',
  RemoteStartRejected: 'not_started',
  DeAuthorized: 'not_started',
  PowerLoss: 'power_loss',
  PowerQuality: 'power_loss',
  GroundFault: 'fault',
  OvercurrentFault: 'fault',
  AbnormalCondition: 'fault',
  EmergencyStop: 'emergency_stop',
  OperatorEnded: 'operator',
  Maintenance: 'operator',
};

/** The reason of an ended session; null without one. An unknown reason is the charger's. */
export function sessionEndReason(
  stoppedReason: string | null | undefined,
): SessionEndReason | null {
  if (stoppedReason == null || stoppedReason === '') return null;
  return REASONS[stoppedReason] ?? 'charger';
}

/** Something went wrong at the charger, so the car may not be charged. */
export function endedByFault(reason: SessionEndReason | null): boolean {
  return reason === 'fault' || reason === 'power_loss' || reason === 'emergency_stop';
}
