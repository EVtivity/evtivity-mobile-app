// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, Card, Checkbox, Screen, Spinner, Text } from '@/components/ui';
import { AccountDataActions } from '@/components/account/AccountDataActions';
import { ApiError, apiErrorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { currentAppLanguage } from '@/lib/i18n';
import {
  answerLegalDocuments,
  DRIVER_LEGAL_KEY,
  legalDocumentNameKey,
  owedDocuments,
  type DriverLegal,
  type DriverLegalDocument,
} from '@/lib/legal';
import { useDriverLegal } from '@/features/legal';
import { LegalText } from './LegalText';

function SignOutButton(): React.JSX.Element {
  const { t } = useTranslation();
  const logout = useAuth((s) => s.logout);
  return (
    <Button
      testID="legal-step-signout"
      variant="outline"
      title={t('auth.signOut')}
      onPress={() => void logout()}
    />
  );
}

/**
 * How long the step waits for the documents (or for /me after they listed
 * nothing owed) before it offers Retry. Sign Out shows while it waits.
 */
export const LEGAL_LOAD_TIMEOUT_MS = 15_000;

/** Waiting for the documents or /me: the spinner, with Sign Out. */
function LegalWaiting(): React.JSX.Element {
  return (
    <Screen scroll>
      <View testID="legal-step-waiting" className="gap-4 pt-8">
        <Spinner />
        <SignOutButton />
      </View>
    </Screen>
  );
}

/** The documents could not be read: the app stays closed, with Retry and Sign Out. */
function LegalRetry({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Screen scroll>
      <View testID="legal-step-unavailable" className="gap-4 pt-8">
        <Text variant="h1">{t('legal.stepTitle')}</Text>
        <Text variant="muted">{message}</Text>
        <Button testID="legal-step-retry" title={t('common.retry')} onPress={onRetry} />
        <SignOutButton />
      </View>
    </Screen>
  );
}

/**
 * The blocking step while the driver owes a legal document: each owed
 * document's text and version with its accept or acknowledge checkbox,
 * Continue (records every answer, with the channel app) and Sign Out, and
 * below it Download My Data and Delete Account for a driver who does not accept.
 */
export function LegalAcceptanceStep({ legal }: { legal: DriverLegal }): React.JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const checkLegal = useAuth((s) => s.checkLegal);
  // Keyed by version id: a newer version loaded while the step is open shows unchecked.
  const [checked, setChecked] = React.useState<ReadonlySet<string>>(new Set());
  const [submitted, setSubmitted] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');

  const docs = owedDocuments(legal);
  const isChecked = (doc: DriverLegalDocument): boolean =>
    doc.current != null && checked.has(doc.current.id);
  const allChecked = docs.every(isChecked);

  const toggle = (versionId: string, value: boolean): void => {
    const next = new Set(checked);
    if (value) next.add(versionId);
    else next.delete(versionId);
    setChecked(next);
  };

  const submit = async (): Promise<void> => {
    setSubmitted(true);
    if (!allChecked) return;
    setPending(true);
    setError('');
    try {
      const owed = await answerLegalDocuments(docs);
      // Nothing left: read /me again, which opens the app.
      if (owed.length === 0) await checkLegal();
    } catch (err) {
      // A newer version (409 LEGAL_DOCUMENT_VERSION_STALE) or a failed write:
      // say why, clear the answers and load the documents again.
      setError(err instanceof ApiError ? apiErrorMessage(err, t) : t('legal.acceptFailed'));
      setChecked(new Set());
      setSubmitted(false);
    } finally {
      setPending(false);
      await queryClient.invalidateQueries({ queryKey: DRIVER_LEGAL_KEY });
    }
  };

  return (
    <Screen scroll>
      <View testID="legal-acceptance-step" className="gap-4">
        <View className="gap-1">
          <Text variant="h1">{t('legal.stepTitle')}</Text>
          <Text variant="muted">{t('legal.stepDescription')}</Text>
        </View>
        {docs.map((doc) => {
          const current = doc.current;
          if (current == null) return null;
          const name = t(legalDocumentNameKey(doc.type));
          const missing = submitted && !isChecked(doc);
          return (
            <Card key={doc.type} testID={`legal-step-${doc.type}`} className="gap-3">
              <View className="gap-1">
                <Text variant="h3">{name}</Text>
                <Text variant="caption">{t('legal.version', { number: current.number })}</Text>
              </View>
              <LegalText html={current.html} />
              <Checkbox
                testID={`legal-step-check-${doc.type}`}
                checked={isChecked(doc)}
                onChange={(value) => toggle(current.id, value)}
                error={missing}
                label={
                  doc.requirement === 'accept'
                    ? t('legal.acceptDocument', { document: name })
                    : t('legal.acknowledgeDocument', { document: name })
                }
              />
              {missing ? (
                <Text className="text-xs text-destructive">
                  {doc.requirement === 'accept'
                    ? t('legal.acceptRequired')
                    : t('legal.acknowledgeRequired')}
                </Text>
              ) : null}
            </Card>
          );
        })}
        {error !== '' ? (
          <Text testID="legal-step-error" className="text-sm text-destructive">
            {error}
          </Text>
        ) : null}
        <Button
          testID="legal-step-continue"
          title={t('legal.continue')}
          loading={pending}
          onPress={() => void submit()}
        />
        <SignOutButton />
        <Card testID="legal-step-leave" className="gap-3">
          <View className="gap-1">
            <Text variant="h3">{t('accountData.leaveTitle')}</Text>
            <Text variant="muted">{t('accountData.leaveDescription')}</Text>
          </View>
          <AccountDataActions />
        </Card>
      </View>
    </Screen>
  );
}

/**
 * Loads the owed documents and shows the step; nothing owed any more opens the
 * app. Every state keeps Sign Out: while it loads (Retry after
 * LEGAL_LOAD_TIMEOUT_MS), on a failed read, and when the documents list nothing
 * owed while /me still reports a document owed.
 */
function LegalOwed(): React.JSX.Element {
  const { t } = useTranslation();
  const checkLegal = useAuth((s) => s.checkLegal);
  const queryClient = useQueryClient();
  // useTranslation renders again on a language change: the text follows it.
  const lang = currentAppLanguage();
  const query = useDriverLegal(lang);
  const nothingOwed = query.data != null && owedDocuments(query.data).length === 0;
  // /me still owes after the documents listed nothing owed (the gate is still shown).
  const [mismatch, setMismatch] = React.useState(false);
  const [timedOut, setTimedOut] = React.useState(false);
  // Each Retry starts the wait again.
  const [attempt, setAttempt] = React.useState(0);
  const waiting = !query.isError && !mismatch && (query.data == null || nothingOwed);

  React.useEffect(() => {
    if (!nothingOwed) return;
    // Opens the app when /me agrees; this component is gone then.
    void checkLegal().then(() => setMismatch(true));
  }, [nothingOwed, checkLegal]);

  React.useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setTimedOut(true), LEGAL_LOAD_TIMEOUT_MS);
    return () => {
      clearTimeout(timer);
      setTimedOut(false);
    };
  }, [waiting, attempt]);

  const retry = async (): Promise<void> => {
    setMismatch(false);
    setTimedOut(false);
    setAttempt((n) => n + 1);
    // A read that never answered would be joined, not repeated: drop it first.
    await queryClient.cancelQueries({ queryKey: [...DRIVER_LEGAL_KEY, lang] });
    const [result] = await Promise.all([query.refetch(), checkLegal()]);
    if (result.data != null && owedDocuments(result.data).length === 0) setMismatch(true);
  };

  if (query.isError) {
    return (
      <LegalRetry
        message={
          query.error instanceof ApiError
            ? apiErrorMessage(query.error, t)
            : t('errors.LEGAL_ACCEPTANCE_UNAVAILABLE')
        }
        onRetry={() => void retry()}
      />
    );
  }
  if (mismatch || (waiting && timedOut)) {
    return (
      <LegalRetry message={t('errors.LEGAL_ACCEPTANCE_UNAVAILABLE')} onRetry={() => void retry()} />
    );
  }
  if (query.data == null || nothingOwed) return <LegalWaiting />;
  return <LegalAcceptanceStep legal={query.data} />;
}

/**
 * Shown instead of the app while the signed-in driver owes a legal document
 * (the step) or the documents cannot be checked (Retry and Sign Out). Every
 * sign-in path and the app start reach the app through it, and a 403
 * LEGAL_ACCEPTANCE_REQUIRED on any request brings it back.
 */
export function LegalGate(): React.JSX.Element {
  const { t } = useTranslation();
  const legal = useAuth((s) => s.legal);
  const checkLegal = useAuth((s) => s.checkLegal);
  const [retrying, setRetrying] = React.useState(false);

  if (legal === 'unavailable') {
    if (retrying) return <LegalWaiting />;
    return (
      <LegalRetry
        message={t('errors.LEGAL_ACCEPTANCE_UNAVAILABLE')}
        onRetry={() => {
          setRetrying(true);
          void checkLegal().finally(() => setRetrying(false));
        }}
      />
    );
  }
  return <LegalOwed />;
}
