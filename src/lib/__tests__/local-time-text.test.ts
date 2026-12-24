// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import i18next from 'i18next';
import { localTimeText } from '@/lib/local-time-text';
import { initTestI18n } from '@/test-utils/i18n';

beforeAll(initTestI18n);

it.each([
  ['America/New_York', 'Times are local time in New York'],
  ['America/Argentina/Buenos_Aires', 'Times are local time in Buenos Aires'],
  ['Etc/UTC', 'Times are in UTC'],
  ['UTC', 'Times are in UTC'],
])('names %s in words', (zone, text) => {
  expect(localTimeText(zone, i18next.t.bind(i18next))).toBe(text);
});
