// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Users } from '@/components/icons';
import {
  Screen,
  Text,
  Button,
  Spinner,
  EmptyState,
  BackButton,
  ListItemCard,
  useToast,
  useApiErrorToast,
  useConfirm,
} from '@/components/ui';
import { hsl } from '@/lib/theme';
import { formatDate } from '@/lib/format';
import { usePullToRefresh } from '@/lib/use-pull-to-refresh';
import { invitationBillingText, type FleetInvitationAction } from '@/lib/fleet-invitations';
import { useAnswerFleetInvitation, useFleetInvitations } from '@/features/fleet-invitations';

// The fleet invitations addressed to the driver: accept or decline each, after
// a confirmation. A refusal (404 FLEET_INVITATION_NOT_FOUND, 409
// FLEET_INVITATION_NOT_PENDING) shows its message and the list reloads.
export default function FleetInvitationsScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const toast = useToast();
  const showApiError = useApiErrorToast();
  const confirm = useConfirm();
  const invitations = useFleetInvitations();
  const answer = useAnswerFleetInvitation();
  const { refreshing, onRefresh } = usePullToRefresh(() => invitations.refetch());

  const onAnswer = async (id: string, action: FleetInvitationAction): Promise<void> => {
    const accept = action === 'accept';
    const ok = await confirm({
      title: t(accept ? 'fleetInvitations.acceptTitle' : 'fleetInvitations.declineTitle'),
      message: t(accept ? 'fleetInvitations.acceptConfirm' : 'fleetInvitations.declineConfirm'),
      confirmText: t(accept ? 'fleetInvitations.accept' : 'fleetInvitations.decline'),
      destructive: !accept,
    });
    if (!ok) return;
    try {
      await answer.mutateAsync({ id, action });
      toast.show(t(accept ? 'fleetInvitations.accepted' : 'fleetInvitations.declined'), 'success');
    } catch (err) {
      showApiError(err);
    }
  };

  const items = invitations.data ?? [];

  return (
    <Screen scroll refreshing={refreshing} onRefresh={onRefresh}>
      <BackButton />
      <Text variant="h1" className="mb-4">
        {t('fleetInvitations.title')}
      </Text>

      {invitations.isLoading ? (
        <Spinner />
      ) : invitations.isError && items.length === 0 ? (
        <EmptyState
          icon={<Users size={40} color={hsl('mutedForeground')} />}
          title={t('fleetInvitations.loadFailed')}
          action={
            <Button
              testID="fleet-invitations-retry"
              title={t('common.retry')}
              variant="secondary"
              size="sm"
              onPress={() => void invitations.refetch()}
            />
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Users size={40} color={hsl('mutedForeground')} />}
          title={t('fleetInvitations.empty')}
        />
      ) : (
        <View className="gap-3">
          {items.map((inv) => (
            <ListItemCard
              key={inv.id}
              testID={`fleet-invitation-${inv.id}`}
              title={inv.fleetName}
              subtitle={t('fleetInvitations.company', { company: inv.companyName })}
              footer={
                <View className="gap-3">
                  <View className="gap-1">
                    {inv.inviterName != null ? (
                      <Text variant="muted">
                        {t('fleetInvitations.invitedBy', { name: inv.inviterName })}
                      </Text>
                    ) : null}
                    <Text>{invitationBillingText(inv.billing, t)}</Text>
                    <Text variant="muted">
                      {t('fleetInvitations.expires', { date: formatDate(inv.expiresAt) })}
                    </Text>
                  </View>
                  <View className="flex-row gap-3">
                    <View className="flex-1">
                      <Button
                        testID={`fleet-invitation-accept-${inv.id}`}
                        title={t('fleetInvitations.accept')}
                        disabled={answer.isPending}
                        onPress={() => void onAnswer(inv.id, 'accept')}
                      />
                    </View>
                    <View className="flex-1">
                      <Button
                        testID={`fleet-invitation-decline-${inv.id}`}
                        title={t('fleetInvitations.decline')}
                        variant="outline"
                        disabled={answer.isPending}
                        onPress={() => void onAnswer(inv.id, 'decline')}
                      />
                    </View>
                  </View>
                </View>
              }
            />
          ))}
        </View>
      )}
    </Screen>
  );
}
