// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text, StatusBadge } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatCurrency, formatEnergyWh, formatDuration, formatDate } from '@/lib/format';
import { costContainsTax } from '@/lib/price-display';
import { sessionCostCents, sessionCostText } from '@/lib/session-cost';
import { endedByFault, sessionEndReason } from '@/lib/session-end-reason';
import {
  pausedBy,
  pausedLabelKey,
  sessionStatusTone,
  sessionStatusLabelKey,
  SESSION_TONE_COLOR,
} from '@/lib/status';
import { accountBillingStateKey } from '@/lib/fleet-billing';
import type { ChargingSession } from '@/lib/types';
import { useSession, type SessionDetail } from '@/features/sessions';
import { useChargingPointPath } from '@/lib/use-charging-point-path';

interface SessionRowProps {
  session: ChargingSession;
  onPress?: () => void;
}

/** Everything the row shows that moves on while the session runs and when it ends. */
function pickLive(s: SessionDetail, listed: ChargingSession): Partial<ChargingSession> {
  return {
    status: s.status as ChargingSession['status'],
    endedAt: s.endedAt,
    energyDeliveredWh: s.energyDeliveredWh ?? listed.energyDeliveredWh,
    currentCostCents: s.currentCostCents ?? undefined,
    finalCostCents: s.finalCostCents ?? undefined,
    taxCents: s.taxCents,
    isFree: s.isFree,
    idleStartedAt: s.idleStartedAt,
    pausedBy: s.pausedBy,
    stoppedReason: s.stoppedReason,
  };
}

// Memoized: in lists this row only re-renders when its session or handler
// actually changes, not whenever the parent screen re-renders (e.g. polling).
export const SessionRow = React.memo(function SessionRow({
  session: listed,
  onPress,
}: SessionRowProps): React.JSX.Element {
  const { t } = useTranslation();
  // The list is read once; a running session is read again and again.
  const running = useSession(listed.status === 'active' ? listed.id : '').data;
  const session: ChargingSession =
    running != null ? { ...listed, ...pickLive(running, listed) } : listed;
  const pausedKey = pausedLabelKey(pausedBy(session));
  const idle = pausedKey != null;
  const chargingPointPath = useChargingPointPath();
  const path = chargingPointPath(session);
  const cost = sessionCostCents(session);
  // Costs include tax. Say so only when the tax stored with the cost is above 0.
  const amount = sessionCostText(session, t);
  const costLabel = costContainsTax(cost, session.taxCents)
    ? t('common.amountInclTax', { amount })
    : amount;
  const endReason = session.status === 'active' ? null : sessionEndReason(session.stoppedReason);
  // The server also calls a charge completed that a fault ended, as on the session itself.
  const faulted = session.status === 'completed' && endedByFault(endReason);
  const wrong = faulted || session.status === 'failed' || session.status === 'faulted';
  const refunded = session.payment?.refundedCents ?? 0;
  const paymentNote =
    refunded > 0
      ? t('activity.refunded', { amount: formatCurrency(refunded, session.currency) })
      : session.payment?.status === 'failed' && session.accountBilling == null && (cost ?? 0) > 0
        ? t('activity.paymentFailed')
        : null;
  const summary = [
    formatDate(session.startedAt),
    formatDuration(session.startedAt, session.endedAt),
    formatEnergyWh(session.energyDeliveredWh),
  ]
    // A line breaks between the parts, never between an amount and its unit.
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
            pausedKey != null
              ? t(pausedKey)
              : faulted
                ? t('charge.detail.endedByFault')
                : t(sessionStatusLabelKey(session.status), { defaultValue: session.status })
          }
          colorStyle={{
            backgroundColor:
              SESSION_TONE_COLOR[sessionStatusTone(faulted ? 'faulted' : session.status, idle)],
          }}
        />
      </View>
      {/* The cost goes below when both do not fit: a longer language, a large font. */}
      <View className="flex-row flex-wrap items-end justify-between gap-x-2">
        <Text variant="muted">{summary}</Text>
        <Text testID={`session-row-cost-${session.id}`} variant="title" tabular className="ml-auto">
          {costLabel}
        </Text>
      </View>
      {paymentNote != null ? (
        <Text testID={`session-row-payment-${session.id}`} variant="muted">
          {paymentNote}
        </Text>
      ) : null}
      {wrong && endReason != null ? (
        <Text testID={`session-row-end-${session.id}`} variant="muted">
          {t(`sessionEndReason.${endReason}`)}
        </Text>
      ) : null}
      {session.accountBilling != null && session.accountBilling.fleetName != null ? (
        <Text testID={`session-row-fleet-${session.id}`} variant="muted">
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
