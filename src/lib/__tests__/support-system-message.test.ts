// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import i18next from 'i18next';
import { supportSystemMessageLabel } from '@/lib/support-system-message';
import de from '../i18n/de.json';
import en from '../i18n/en.json';
import es from '../i18n/es.json';
import zh from '../i18n/zh.json';
import zhTW from '../i18n/zh-TW.json';

it.each([
  ['en', en],
  ['de', de],
  ['es', es],
  ['zh', zh],
  ['zh-TW', zhTW],
])('says in %s that the driver closed or reopened the case', async (lng, translation) => {
  const i18n = i18next.createInstance();
  await i18n.init({ lng, resources: { [lng]: { translation } } });
  const say = (body: string): string => supportSystemMessageLabel(i18n.t, body);
  expect(say('Closed by the driver')).toBe(translation.support.system.driverClosed);
  expect(say('Reopened by the driver')).toBe(translation.support.system.driverReopened);
  expect(say('Something else')).toBe('Something else');

  // A driver reads these too: they came in English whatever the language.
  const { system, status, priorities } = translation.support;
  expect(say('Status changed from open to in_progress')).toBe(
    system.statusChanged.replace('{{from}}', status.open).replace('{{to}}', status.in_progress),
  );
  expect(say('Priority changed from low to high')).toBe(
    system.priorityChanged.replace('{{from}}', priorities.low).replace('{{to}}', priorities.high),
  );
  expect(say('Assigned to Ana & Ben')).toContain('Ana');
  expect(say('Refund of $5.00 issued for session ses_1')).toBe(
    system.refundIssued.replace('{{amount}}', '$5.00').replace('{{session}}', 'ses_1'),
  );
});
