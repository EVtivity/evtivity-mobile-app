// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import type { SessionLimit } from '@/features/sessions';

/** Below the status of a session, as in the portal: why it stands and what that costs. */
export function SessionNotes({
  active,
  limitReached,
  idleFeeStartsAt,
  now,
}: {
  active: boolean;
  /** The limit the charger reported reaching. */
  limitReached: SessionLimit | null | undefined;
  /** When the idle fee starts or started, null without one. */
  idleFeeStartsAt: string | null | undefined;
  /** When the session was read. */
  now: number;
}): React.JSX.Element | null {
  const { t } = useTranslation();
  const idleFee = active ? idleFeeStartsAt : null;
  if (limitReached == null && idleFee == null) return null;
  return (
    <View accessibilityLiveRegion="polite" className="gap-1">
      {limitReached != null ? (
        <Text testID="session-limit-note" className="text-center text-sm">
          {t(`charge.detail.${active ? 'limitReached' : 'limitEnded'}.${limitReached}`)}
        </Text>
      ) : null}
      {idleFee != null ? (
        <Text testID="session-idle-fee-note" className="text-center text-sm">
          {t(
            new Date(idleFee).getTime() > now
              ? 'charge.detail.idleFeeFrom'
              : 'charge.detail.idleFeeSince',
            { time: formatDateTime(idleFee) },
          )}
        </Text>
      ) : null}
    </View>
  );
}
