// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text, StatusBadge } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatCurrency, formatEnergyWh, formatDuration, formatDate } from '@/lib/format';
import { costContainsTax } from '@/lib/price-display';
import { sessionStatusTone, sessionStatusLabelKey, SESSION_TONE_COLOR } from '@/lib/status';
import { accountBillingStateKey } from '@/lib/fleet-billing';
import type { ChargingSession } from '@/lib/types';
import { useSession, type SessionDetail } from '@/features/sessions';
import { useChargingPointPath } from '@/lib/use-charging-point-path';

interface SessionRowProps {
  session: ChargingSession;
  onPress?: () => void;
}

function pickLive(
  s: SessionDetail,
): Pick<ChargingSession, 'currentCostCents' | 'idleStartedAt' | 'taxCents'> {
  return {
    currentCostCents: s.currentCostCents ?? undefined,
    idleStartedAt: s.idleStartedAt,
    taxCents: s.taxCents,
  };
}

// Memoized: in lists this row only re-renders when its session or handler
// actually changes, not whenever the parent screen re-renders (e.g. polling).
export const SessionRow = React.memo(function SessionRow({
  session: listed,
  onPress,
}: SessionRowProps): React.JSX.Element {
  const { t } = useTranslation();
  // The list knows neither the running cost nor that the car stopped charging.
  const running = useSession(listed.status === 'active' ? listed.id : '').data;
  const session: ChargingSession = running != null ? { ...listed, ...pickLive(running) } : listed;
  const idle = session.status === 'active' && session.idleStartedAt != null;
  const chargingPointPath = useChargingPointPath();
  const path = chargingPointPath(session);
  const cost =
    session.status === 'completed'
      ? session.finalCostCents
      : (session.currentCostCents ?? session.finalCostCents);
  // Costs include tax. Say so only when the tax stored with the cost is above 0.
  const amount = formatCurrency(cost, session.currency);
  const costLabel = costContainsTax(cost, session.taxCents)
    ? t('common.amountInclTax', { amount })
    : amount;
  // Breaks only between the values, never inside one.
  const summary = [
    formatDate(session.startedAt),
    formatDuration(session.startedAt, session.endedAt),
    formatEnergyWh(session.energyDeliveredWh),
  ]
    .map((part) => part.replace(/ /g, '\u00a0'))
    .join(' · ');
  return (
    <Pressable
      testID={`session-row-${session.id}`}
      onPress={onPress}
      disabled={onPress == null}
      className={cn('gap-1 py-3', onPress != null && 'active:opacity-70')}
    >
      <View className="flex-row items-center gap-2">
        <Text
          testID={`session-row-path-${session.id}`}
          variant="title"
          numberOfLines={1}
          className="flex-1"
          accessibilityLabel={path === '' ? undefined : path}
        >
          {path === '' ? session.stationId : path}
        </Text>
        <StatusBadge
          label={
            idle
              ? t('status.idle')
              : t(sessionStatusLabelKey(session.status), { defaultValue: session.status })
          }
          colorStyle={{
            backgroundColor: SESSION_TONE_COLOR[sessionStatusTone(session.status, idle)],
          }}
        />
      </View>
      {/* Wraps: the date and the energy are longer in some languages and fonts. */}
      <View className="flex-row items-end gap-2">
        <Text variant="muted" className="flex-1">
          {summary}
        </Text>
        <Text testID={`session-row-cost-${session.id}`} variant="title" tabular>
          {costLabel}
        </Text>
      </View>
      {session.accountBilling != null && session.accountBilling.fleetName != null ? (
        <Text testID={`session-row-fleet-${session.id}`} variant="muted" numberOfLines={1}>
          {t(
            session.accountBilling.invoicedTo === 'member'
              ? 'fleetBilling.memberSessionLine'
              : 'fleetBilling.sessionLine',
            {
              fleet: session.accountBilling.fleetName,
              state: t(
                accountBillingStateKey(
                  session.accountBilling.state,
                  session.accountBilling.invoicedTo,
                ),
              ),
            },
          )}
        </Text>
      ) : null}
    </Pressable>
  );
});
