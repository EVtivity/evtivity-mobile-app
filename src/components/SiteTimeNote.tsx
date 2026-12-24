// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Text } from '@/components/ui';
import { isOtherTimeZone } from '@/lib/format';
import { localTimeText } from '@/lib/local-time-text';

/** Where the times beside it count, when the clock of the site is not the phone's. */
export function SiteTimeNote({
  timeZone,
}: {
  timeZone: string | null | undefined;
}): React.JSX.Element | null {
  const { t } = useTranslation();
  if (timeZone == null || !isOtherTimeZone(timeZone)) return null;
  return (
    <Text testID="site-time-note" variant="muted" className="text-sm">
      {localTimeText(timeZone, t)}
    </Text>
  );
}
