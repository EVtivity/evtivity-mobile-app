// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Text } from './Text';
import { CloudSlash } from '@/components/icons';
import { useConnection } from '@/lib/connection';
import { formatTime } from '@/lib/format';

// A single lost request on a weak mobile network is no lost connection.
export const OFFLINE_NOTICE_DELAY_MS = 2_000;

/**
 * One line on top of every screen while the server cannot be reached: the
 * screen keeps its last values, and the line says from when they are.
 */
export function ConnectionNotice(): React.JSX.Element | null {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const offline = useConnection((s) => s.offline);
  const lastContactAt = useConnection((s) => s.lastContactAt);
  const [shown, setShown] = React.useState(offline);

  React.useEffect(() => {
    const h = setTimeout(() => setShown(offline), offline ? OFFLINE_NOTICE_DELAY_MS : 0);
    return () => clearTimeout(h);
  }, [offline]);

  if (!offline || !shown) return null;
  return (
    <View
      testID="connection-notice"
      accessibilityLiveRegion="polite"
      className="mx-4 mt-2 flex-row items-center gap-2 rounded-xl bg-amber-100 px-3 py-2"
    >
      <CloudSlash size={18} color="#78350f" />
      <Text weight="medium" className="flex-1 text-[13px] text-amber-900">
        {lastContactAt != null
          ? t('common.offlineSince', { time: formatTime(lastContactAt) })
          : t('common.offlineNoData')}
      </Text>
      <Pressable
        testID="connection-retry"
        accessibilityRole="button"
        hitSlop={12}
        onPress={() => void queryClient.refetchQueries({ type: 'active' })}
        className="active:opacity-60"
      >
        <Text weight="bold" className="text-[13px] text-amber-900 underline">
          {t('common.retry')}
        </Text>
      </Pressable>
    </View>
  );
}
