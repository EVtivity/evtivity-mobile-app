// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { endedByFault, sessionEndReason } from '@/lib/session-end-reason';
import { CSMS_STOP_REASONS, SESSION_END_REASONS } from '@/lib/session-end-reason.generated';
import de from '../i18n/de.json';
import en from '../i18n/en.json';
import es from '../i18n/es.json';
import zh from '../i18n/zh.json';
import zhTW from '../i18n/zh-TW.json';

it.each([
  ['Remote', 'remote', false],
  ['PreAuthDeclined', 'payment', false],
  ['EVDisconnected', 'unplugged', false],
  ['UsageLimit', 'fleet_limit', false],
  ['CardChargeScope', 'fleet_scope', false],
  ['GroundFault', 'fault', true],
  ['PowerLoss', 'power_loss', true],
  ['EmergencyStop', 'emergency_stop', true],
  ['SomethingNew', 'charger', false],
  ['', null, false],
  [null, null, false],
])('reads %p as %p', (raw, reason, fault) => {
  expect(sessionEndReason(raw)).toBe(reason);
  expect(endedByFault(sessionEndReason(raw))).toBe(fault);
});

it('has a sentence for every reason in every language', () => {
  for (const locale of [en, de, es, zh, zhTW]) {
    for (const reason of SESSION_END_REASONS) expect(locale.sessionEndReason[reason]).toBeTruthy();
  }
});

it('blames the charger for no reason that is the fleet’s, the payment’s or the driver’s', () => {
  expect(CSMS_STOP_REASONS.filter((r) => sessionEndReason(r) === 'charger')).toEqual([
    'EndRequestFailed',
    'GhostRecovered',
    'StaleSession',
    'Superseded',
  ]);
});
