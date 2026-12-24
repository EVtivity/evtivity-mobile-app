// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { TFunction } from 'i18next';

/**
 * The time zone of a site in words, as in the portal: "Times are local time in
 * New York". The city of the IANA name; a zone without one (UTC) by its name.
 */
export function localTimeText(timeZone: string, t: TFunction): string {
  const city = timeZone.includes('/') && !timeZone.startsWith('Etc/');
  return city
    ? t('charge.restrictionTimezone', {
        place: timeZone.slice(timeZone.lastIndexOf('/') + 1).replace(/_/g, ' '),
      })
    : t('charge.restrictionTimezoneUtc', { timezone: timeZone.replace(/^Etc\//, '') });
}
