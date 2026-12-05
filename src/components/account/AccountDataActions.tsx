// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { ScrollView, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import * as WebBrowser from 'expo-web-browser';
import { Download, Trash2 } from '@/components/icons';
import { Button, Sheet, Spinner, Text, useToast } from '@/components/ui';
import { ApiError, apiErrorMessage, portalPageUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatCurrency } from '@/lib/format';
import { hsl } from '@/lib/theme';
import { useBranding } from '@/features/app-info';
import {
  ACCOUNT_DELETION_KEY,
  deleteAccount,
  deletionBlockerOf,
  getAccountDeletionStatus,
  needsPortalProof,
  refusedProofKinds,
  shareAccountData,
} from '@/lib/account-data';
import { DeletionProofField, useDeletionProof } from './DeletionProofField';

/** The portal page with Download My Data and Delete Account. */
export const PORTAL_ACCOUNT_DATA_PATH = '/account/data';

const NO_PROOF_KINDS: string[] = [];

/**
 * Download My Data and Delete Account (GDPR Articles 20 and 17), on the
 * Account > Your Data screen and on the legal acceptance step, so a driver
 * who does not accept can still take their data and leave. Both routes work
 * while a legal document is owed.
 */
export function AccountDataActions(): React.JSX.Element {
  const { t } = useTranslation();
  const toast = useToast();
  const endLocalSession = useAuth((s) => s.endLocalSession);
  const branding = useBranding();
  const [downloading, setDownloading] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [submitted, setSubmitted] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [error, setError] = React.useState('');

  // Read when the section renders, so a blocker disables Delete Account before
  // the sheet opens; read again when the sheet opens.
  const status = useQuery({
    queryKey: ACCOUNT_DELETION_KEY,
    queryFn: getAccountDeletionStatus,
    staleTime: 0,
  });
  const blockers = status.data?.blockers ?? [];
  // Enabled only once the status lists no blocker. A failed read keeps it
  // enabled: the sheet shows the error with Retry.
  const deleteDisabled = status.isPending || blockers.length > 0;
  const prepaid = status.data?.prepaidBalance ?? null;
  const portalOnly = status.data != null && needsPortalProof(status.data.proofKinds);
  const portalUrl = portalPageUrl(branding.data?.portalUrl, PORTAL_ACCOUNT_DATA_PATH);
  // The proof kinds only while the dialog can take a proof: an emailed or
  // texted code goes out when the dialog shows that kind, never before.
  const proofState = useDeletionProof(
    open && status.data != null && blockers.length === 0 ? status.data.proofKinds : NO_PROOF_KINDS,
  );

  const download = async (): Promise<void> => {
    setDownloading(true);
    try {
      await shareAccountData();
    } catch (err) {
      // 429 RATE_LIMITED and other refusals name their reason; a failed save or share does not.
      toast.show(
        err instanceof ApiError ? apiErrorMessage(err, t) : t('accountData.downloadFailed'),
        'error',
      );
    } finally {
      setDownloading(false);
    }
  };

  const close = (): void => {
    setOpen(false);
    proofState.reset();
    setSubmitted(false);
    setError('');
  };

  const confirmDelete = async (): Promise<void> => {
    setSubmitted(true);
    const proof = proofState.proof;
    if (proof == null || blockers.length > 0) return;
    setDeleting(true);
    setError('');
    try {
      await deleteAccount(proof);
    } catch (err) {
      const blocker = deletionBlockerOf(err);
      if (blocker != null) setError(t(`accountData.blockers.${blocker}`));
      else if (err instanceof ApiError) setError(apiErrorMessage(err, t));
      else setError(t('accountData.deleteFailed'));
      // A missing or wrong kind of proof lists the kinds now accepted: read them again.
      if (blocker != null || refusedProofKinds(err) != null) void status.refetch();
      proofState.reject(err instanceof ApiError ? (err.code ?? null) : null);
      setDeleting(false);
      return;
    }
    setDeleting(false);
    close();
    toast.show(t('accountData.deleted'), 'success');
    // The API ended every session: clear the stored tokens; the app goes to sign-in.
    await endLocalSession();
  };

  return (
    <View testID="account-data-actions" className="gap-4">
      <View className="gap-2">
        <Text variant="muted">{t('accountData.downloadDescription')}</Text>
        <Button
          testID="account-data-download"
          variant="outline"
          title={t('accountData.download')}
          leftIcon={<Download size={18} color={hsl('foreground')} />}
          loading={downloading}
          onPress={() => void download()}
        />
      </View>
      <View className="gap-2">
        <Text variant="muted">{t('accountData.deleteDescription')}</Text>
        <Button
          testID="account-data-delete"
          variant="destructive"
          title={t('accountData.delete')}
          leftIcon={<Trash2 size={18} color="#ffffff" />}
          disabled={deleteDisabled}
          onPress={() => {
            setOpen(true);
            void status.refetch();
          }}
        />
        {blockers.length > 0 ? (
          <View testID="account-delete-blocked-inline" className="gap-1">
            <Text weight="semibold" className="text-sm text-destructive">
              {t('accountData.deleteBlocked')}
            </Text>
            {blockers.map((b) => (
              <Text key={b} className="text-sm text-destructive">
                {`• ${t(`accountData.blockers.${b}`)}`}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
      <Sheet visible={open} onClose={close} title={t('accountData.deleteTitle')}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="gap-4">
          <Text weight="semibold">{t('accountData.deleteIrreversible')}</Text>
          <Text className="text-sm">{t('accountData.deleteConsequences')}</Text>
          {status.isLoading ? <Spinner /> : null}
          {status.isError ? (
            <View className="gap-2">
              <Text className="text-sm text-destructive">
                {status.error instanceof ApiError
                  ? apiErrorMessage(status.error, t)
                  : t('accountData.loadFailed')}
              </Text>
              <Button
                testID="account-delete-status-retry"
                variant="outline"
                title={t('common.retry')}
                onPress={() => void status.refetch()}
              />
            </View>
          ) : null}
          {blockers.length > 0 ? (
            <View testID="account-delete-blockers" className="gap-1">
              <Text weight="semibold" className="text-sm text-destructive">
                {t('accountData.deleteBlocked')}
              </Text>
              {blockers.map((b) => (
                <Text key={b} className="text-sm text-destructive">
                  {`• ${t(`accountData.blockers.${b}`)}`}
                </Text>
              ))}
            </View>
          ) : null}
          {prepaid != null ? (
            <Text
              testID="account-delete-prepaid"
              weight="semibold"
              className="text-sm text-destructive"
            >
              {t('accountData.prepaidBalanceLost', {
                amount: formatCurrency(prepaid.cents, prepaid.currency),
              })}
            </Text>
          ) : null}
          {status.data != null && blockers.length === 0 && portalOnly ? (
            <View testID="account-delete-portal" className="gap-2">
              <Text className="text-sm">{t('accountData.proofInPortal')}</Text>
              {portalUrl != null ? (
                <Button
                  testID="account-delete-open-portal"
                  variant="outline"
                  title={t('account.openPortal')}
                  onPress={() => void WebBrowser.openBrowserAsync(portalUrl)}
                />
              ) : null}
            </View>
          ) : null}
          {status.data != null && blockers.length === 0 && !portalOnly ? (
            <View className="gap-2">
              <Text variant="label">{t('accountData.deleteProof')}</Text>
              <DeletionProofField
                state={proofState}
                codeMethod={status.data.codeMethod}
                showMissing={submitted}
              />
            </View>
          ) : null}
          {error !== '' ? (
            <Text testID="account-delete-error" className="text-sm text-destructive">
              {error}
            </Text>
          ) : null}
          <View className="gap-2">
            <Button
              testID="account-delete-confirm"
              variant="destructive"
              title={t('accountData.deleteConfirm')}
              loading={deleting}
              disabled={status.data == null || blockers.length > 0 || portalOnly}
              onPress={() => void confirmDelete()}
            />
            <Button variant="outline" title={t('common.cancel')} onPress={close} />
          </View>
        </ScrollView>
      </Sheet>
    </View>
  );
}
