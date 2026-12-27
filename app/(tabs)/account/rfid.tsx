// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, Switch } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { normalizeRfidCardNumber, rfidCardNumberProblem } from '@/lib/rfid-card-number.generated';
import { usePrivateScreen } from '@/lib/use-private-screen';
import { Lock, Nfc } from '@/components/icons';
import {
  Screen,
  Text,
  Button,
  AddButton,
  Field,
  Sheet,
  Spinner,
  EmptyState,
  LoadError,
  BackButton,
  ListItemCard,
  useToast,
  useApiErrorToast,
  useConfirm,
} from '@/components/ui';
import { hsl } from '@/lib/theme';
import { ApiError } from '@/lib/api';
import {
  useRfidTokens,
  useAddRfidToken,
  useToggleRfidToken,
  useRenameRfidToken,
} from '@/features/account';
import { useFeatures } from '@/features/app-info';
import { rfidTokenStatus } from '@/lib/rfid-tokens';

/** The API refused a change because the operator manages the cards. */
function isSelfServiceRefusal(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'RFID_SELF_SERVICE_DISABLED';
}

/** The API refused a change because a fleet owns the card. */
function isFleetRefusal(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'TOKEN_MANAGED_BY_FLEET';
}

function maskToken(value: string): string {
  if (value.length <= 4) return value;
  return `${'•'.repeat(Math.min(8, value.length - 4))}${value.slice(-4)}`;
}

export default function RfidScreen(): React.JSX.Element {
  const { t } = useTranslation();
  // A driver knows no ISO number.
  const typeName = (type: string): string => t(`account.rfidType.${type}`, { defaultValue: type });
  const toast = useToast();
  const showApiError = useApiErrorToast();

  // RFID token values authorize charging: keep them off screenshots.
  usePrivateScreen();

  const confirm = useConfirm();

  const tokens = useRfidTokens();
  const addToken = useAddRfidToken();
  const toggleToken = useToggleRfidToken();
  const renameToken = useRenameRfidToken();
  const queryClient = useQueryClient();
  const features = useFeatures();
  // Missing or still loading reads as on: an older server never refuses.
  const selfService = features.data?.rfidSelfServiceEnabled !== false;

  // The card being renamed and the label typed for it.
  const [renaming, setRenaming] = React.useState<{ id: string; label: string } | null>(null);

  const [open, setOpen] = React.useState(false);
  const [idToken, setIdToken] = React.useState('');
  // Per-token optimistic active state so the controlled Switch reflects the
  // user's toggle immediately instead of fighting the round-trip value.
  const [pendingActive, setPendingActive] = React.useState<Record<string, boolean>>({});

  /** A screen opened before the operator turned self-service off: reload the flag. */
  const onRefused = React.useCallback(
    (err: unknown): void => {
      if (isFleetRefusal(err)) {
        // A card a fleet took over after the list loaded: reload it read-only.
        void queryClient.invalidateQueries({ queryKey: ['rfid-tokens'] });
        setRenaming(null);
        return;
      }
      if (!isSelfServiceRefusal(err)) return;
      void queryClient.invalidateQueries({ queryKey: ['features'] });
      setOpen(false);
      setRenaming(null);
    },
    [queryClient],
  );

  const clearPending = React.useCallback((id: string) => {
    setPendingActive((m) => {
      const next = { ...m };
      delete next[id];
      return next;
    });
  }, []);

  const numberProblem = rfidCardNumberProblem(idToken);

  const onAdd = async (): Promise<void> => {
    try {
      await addToken.mutateAsync({ idToken: normalizeRfidCardNumber(idToken) });
      setIdToken('');
      setOpen(false);
      toast.show(t('account.rfidAdded'), 'success');
    } catch (err) {
      // 409 VEHICLE_ID_IN_USE: the number is another driver's vehicle id. The
      // shared message speaks of Autocharge vehicles, so say it for a card.
      if (err instanceof ApiError && err.code === 'VEHICLE_ID_IN_USE') {
        toast.show(t('account.rfidVehicleIdInUse'), 'error');
        return;
      }
      showApiError(err);
      onRefused(err);
    }
  };

  const onRename = async (): Promise<void> => {
    if (renaming == null) return;
    try {
      await renameToken.mutateAsync(renaming);
      setRenaming(null);
      toast.show(t('account.rfidRenamed'), 'success');
    } catch (err) {
      showApiError(err);
      onRefused(err);
    }
  };

  const runToggle = React.useCallback(
    async (id: string, isActive: boolean): Promise<void> => {
      if (!isActive) {
        const ok = await confirm({
          title: t('account.deactivateRfidTitle'),
          message: t('account.deactivateRfidMessage'),
          confirmText: t('common.deactivate'),
          destructive: true,
        });
        if (!ok) {
          clearPending(id);
          return;
        }
      }
      toggleToken.mutate(
        { id, isActive },
        {
          onError: (err) => {
            clearPending(id);
            showApiError(err);
            onRefused(err);
          },
          onSuccess: () => clearPending(id),
        },
      );
    },
    [confirm, toggleToken, showApiError, t, clearPending, onRefused],
  );

  const onToggle = React.useCallback(
    (id: string, isActive: boolean): void => {
      // Reflect the toggle immediately so the controlled Switch does not snap
      // back and fight the native gesture.
      setPendingActive((m) => ({ ...m, [id]: isActive }));
      // Defer the confirm dialog out of the native Switch callback. Mounting a
      // Modal synchronously from a native switch event wedges the screen on the
      // new architecture; a microtask lets the gesture settle first.
      setTimeout(() => void runToggle(id, isActive), 0);
    },
    [runToggle],
  );

  const items = tokens.data ?? [];

  return (
    <Screen scroll>
      <BackButton />
      <Text variant="h1" className="mb-4">
        {t('account.rfid')}
      </Text>

      {selfService ? (
        <AddButton testID="rfid-add" title={t('account.addRfid')} onPress={() => setOpen(true)} />
      ) : (
        // Strictly read-only: the operator adds, changes, blocks and removes cards.
        <Text testID="rfid-managed-by-operator" variant="muted" className="mb-4">
          {t('account.rfidManagedByOperator')}
        </Text>
      )}

      {tokens.isLoading ? (
        <Spinner />
      ) : tokens.data == null ? (
        <LoadError error={tokens.error} onRetry={() => void tokens.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Nfc size={40} color={hsl('mutedForeground')} />}
          title={selfService ? t('account.noRfid') : t('account.noRfidAssigned')}
        />
      ) : (
        <View className="gap-3">
          {items.map((tok) => {
            const status = rfidTokenStatus(tok);
            const label = tok.label != null && tok.label !== '' ? tok.label : null;
            // A fleet card is read-only: only the fleet changes, removes or reactivates it.
            const fleetCard = tok.managedByFleet === true;
            const editable = selfService && !fleetCard;
            return (
              <ListItemCard
                key={tok.id}
                // A labelled card leads with its label, the masked number below it.
                title={label ?? maskToken(tok.idToken)}
                subtitle={
                  label != null
                    ? `${maskToken(tok.idToken)} · ${typeName(tok.tokenType)}`
                    : typeName(tok.tokenType)
                }
                footer={
                  <View className="items-start gap-1">
                    {fleetCard &&
                    (tok.refusedAtStations === true || features.data?.fleetEnabled === false) ? (
                      <Text
                        testID={`rfid-fleet-refused-${tok.idToken}`}
                        variant="small"
                        className="text-destructive"
                      >
                        {t('account.rfidFleetCardRefused')}
                      </Text>
                    ) : fleetCard ? (
                      <Text
                        testID={`rfid-fleet-${tok.idToken}`}
                        variant="small"
                        className="text-muted-foreground"
                      >
                        {t('account.rfidManagedByFleet', {
                          fleet: tok.fleetName ?? t('account.rfidYourFleet'),
                        })}
                      </Text>
                    ) : null}
                    {status === 'blocked' || status === 'expired' ? (
                      <Text
                        testID={`rfid-status-${tok.idToken}`}
                        variant="small"
                        className="text-destructive"
                      >
                        {t(
                          status === 'blocked'
                            ? 'account.rfidBlockedByOperator'
                            : 'account.rfidExpired',
                        )}
                      </Text>
                    ) : !editable && status === 'inactive' ? (
                      <Text
                        testID={`rfid-status-${tok.idToken}`}
                        variant="small"
                        className="text-muted-foreground"
                      >
                        {t('account.rfidInactive')}
                      </Text>
                    ) : null}
                    {/* A rename changes no status, so a blocked card can be renamed too. */}
                    {editable ? (
                      <Button
                        testID={`rfid-rename-${tok.idToken}`}
                        title={t('account.renameRfid')}
                        variant="ghost"
                        size="sm"
                        onPress={() => setRenaming({ id: tok.id, label: label ?? '' })}
                      />
                    ) : null}
                  </View>
                }
                right={
                  // Only the operator can reactivate a card the operator
                  // deactivated: no switch, a lock instead.
                  status === 'blocked' ? (
                    <View
                      testID={`rfid-locked-${tok.idToken}`}
                      accessibilityLabel={t('account.rfidBlockedByOperator')}
                    >
                      <Lock size={20} color={hsl('mutedForeground')} />
                    </View>
                  ) : !editable ? undefined : (
                    <Switch
                      testID={`rfid-switch-${tok.idToken}`}
                      accessibilityLabel={label ?? maskToken(tok.idToken)}
                      value={pendingActive[tok.id] ?? tok.isActive}
                      onValueChange={(v) => onToggle(tok.id, v)}
                      trackColor={{ true: hsl('primary'), false: hsl('muted') }}
                    />
                  )
                }
              />
            );
          })}
        </View>
      )}

      <Sheet
        visible={selfService && open}
        onClose={() => setOpen(false)}
        title={t('account.addRfid')}
      >
        <Field
          testID="rfid-card-input"
          label={t('account.cardNumber')}
          value={idToken}
          onChangeText={setIdToken}
          autoCapitalize="characters"
          autoCorrect={false}
          helper={t('account.rfidNumberLength')}
          {...(numberProblem === 'characters' ? { error: t('account.rfidNumberCharacters') } : {})}
        />
        <Button
          testID="rfid-submit"
          title={t('common.add')}
          loading={addToken.isPending}
          disabled={numberProblem != null}
          onPress={() => void onAdd()}
        />
      </Sheet>

      <Sheet
        visible={selfService && renaming != null}
        onClose={() => setRenaming(null)}
        title={t('account.renameRfid')}
      >
        <Field
          testID="rfid-label-input"
          label={t('account.rfidLabel')}
          helper={t('account.rfidLabelHint')}
          value={renaming?.label ?? ''}
          onChangeText={(v) => setRenaming((r) => (r == null ? r : { ...r, label: v }))}
          maxLength={100}
        />
        <Button
          testID="rfid-label-submit"
          title={t('common.save')}
          loading={renameToken.isPending}
          onPress={() => void onRename()}
        />
      </Sheet>
    </Screen>
  );
}
