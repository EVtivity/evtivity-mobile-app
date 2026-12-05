// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Field, Segmented, Text } from '@/components/ui';
import { ApiError, apiErrorMessage } from '@/lib/api';
import {
  appProofKinds,
  buildFactorProof,
  sendProofCode,
  type AppProofKind,
  type FactorProof,
} from '@/lib/account-data';

/** An email or SMS code is valid for 5 minutes. */
const CODE_MAX_AGE_MS = 5 * 60_000;

export interface DeletionProof {
  usable: AppProofKind[];
  kind: AppProofKind | undefined;
  choose: (kind: AppProofKind) => void;
  password: string;
  setPassword: (value: string) => void;
  recoveryCode: string;
  setRecoveryCode: (value: string) => void;
  code: string;
  setCode: (value: string) => void;
  codeSent: boolean;
  sending: boolean;
  error: string;
  resend: () => void;
  /** The finished proof, null while incomplete. */
  proof: FactorProof | null;
  /** A call that carried the proof failed with this error code: ask for what it used up. */
  reject: (code: string | null) => void;
  /** Forget everything typed (the dialog closed). */
  reset: () => void;
}

/**
 * The proof the driver gives before the account is deleted, with a kind the
 * account takes and this app can give: an authenticator code, an emailed or
 * texted code (sent through POST /v1/portal/driver/mfa/factor-proof as soon
 * as that kind is shown), a recovery code or the password. The first kind the
 * account has is the default.
 */
export function useDeletionProof(
  kinds: readonly string[],
  sendCode: () => Promise<number | undefined> = sendProofCode,
): DeletionProof {
  const { t } = useTranslation();
  const usable = React.useMemo(() => appProofKinds(kinds), [kinds]);
  const [chosen, setChosen] = React.useState<AppProofKind | undefined>(undefined);
  const kind = chosen != null && usable.includes(chosen) ? chosen : usable[0];
  const [password, setPassword] = React.useState('');
  const [recoveryCode, setRecoveryCode] = React.useState('');
  const [code, setCode] = React.useState('');
  const [challengeId, setChallengeId] = React.useState<number | undefined>(undefined);
  const [sentAt, setSentAt] = React.useState<number | null>(null);
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState('');
  // A code goes out once while it is valid; a new one is the driver's call.
  const codeRequested = React.useRef(false);

  const proof =
    kind == null ? null : buildFactorProof(kind, { code, challengeId, password, recoveryCode });

  const requestCode = React.useCallback(async (): Promise<void> => {
    codeRequested.current = true;
    setSending(true);
    setError('');
    try {
      const id = await sendCode();
      if (id != null) {
        setChallengeId(id);
        setSentAt(Date.now());
      }
    } catch (err) {
      // A resend limit names its own wait (MFA_RESEND_LIMITED).
      setError(err instanceof ApiError ? apiErrorMessage(err, t) : t('factorProof.sendFailed'));
    } finally {
      setSending(false);
    }
  }, [sendCode, t]);

  // The code kind on screen sends its code, once.
  React.useEffect(() => {
    if (kind === 'code' && !codeRequested.current) void requestCode();
  }, [kind, requestCode]);

  const codeFresh = (): boolean => sentAt != null && Date.now() - sentAt < CODE_MAX_AGE_MS;

  const forgetCode = (): void => {
    setChallengeId(undefined);
    setSentAt(null);
  };

  return {
    usable,
    kind,
    choose: (next) => {
      setChosen(next);
      setPassword('');
      setRecoveryCode('');
      setCode('');
      setError('');
      // Switching back to the code reuses the one sent while it is still valid.
      if (next === 'code' && !codeFresh()) {
        forgetCode();
        codeRequested.current = false;
      }
    },
    password,
    setPassword,
    recoveryCode,
    setRecoveryCode,
    code,
    setCode,
    codeSent: challengeId != null,
    sending,
    error,
    resend: () => {
      setCode('');
      void requestCode();
    },
    proof,
    // A TOTP or recovery code is used up by a failed call, an emailed or texted
    // code too unless only the code was wrong and it is still valid, a
    // password only when it was wrong.
    reject: (failed) => {
      setCode('');
      setRecoveryCode('');
      if (failed === 'INVALID_PASSWORD') setPassword('');
      const codeStillValid = failed === 'MFA_CODE_INVALID' && codeFresh();
      if (kind !== 'code' || codeStillValid) return;
      forgetCode();
      void requestCode();
    },
    reset: () => {
      setChosen(undefined);
      setPassword('');
      setRecoveryCode('');
      setCode('');
      setError('');
      forgetCode();
      codeRequested.current = false;
    },
  };
}

/** The proof fields of the delete dialog. */
export function DeletionProofField({
  state,
  codeMethod,
  showMissing,
}: {
  state: DeletionProof;
  codeMethod: string | null;
  /** The driver tried to delete: say the proof is missing while it is. */
  showMissing: boolean;
}): React.JSX.Element | null {
  const { t } = useTranslation();
  const { kind } = state;
  if (kind == null) return null;

  const labelOf = (k: AppProofKind): string => {
    if (k === 'totp') return t('factorProof.kindTotp');
    if (k === 'code') {
      return t(codeMethod === 'sms' ? 'factorProof.kindCodeSms' : 'factorProof.kindCodeEmail');
    }
    if (k === 'recovery_code') return t('factorProof.kindRecoveryCode');
    return t('factorProof.kindPassword');
  };

  return (
    <View testID="account-delete-proof" className="gap-3">
      {state.usable.length > 1 ? (
        <View className="gap-2">
          <Text variant="label">{t('factorProof.chooseLabel')}</Text>
          <Segmented
            segments={state.usable.map((k) => ({ value: k, label: labelOf(k) }))}
            value={kind}
            onChange={state.choose}
          />
        </View>
      ) : null}
      {kind === 'password' ? (
        <Field
          testID="account-delete-password"
          label={t('factorProof.passwordLabel')}
          value={state.password}
          onChangeText={state.setPassword}
          secureTextEntry
          autoComplete="current-password"
        />
      ) : kind === 'recovery_code' ? (
        <Field
          testID="account-delete-recovery-code"
          label={t('factorProof.recoveryCodeLabel')}
          value={state.recoveryCode}
          onChangeText={state.setRecoveryCode}
          autoCapitalize="none"
          autoCorrect={false}
        />
      ) : (
        <View className="gap-2">
          {kind === 'code' && state.codeSent ? (
            <Text variant="muted" testID="account-delete-code-sent">
              {t(codeMethod === 'sms' ? 'factorProof.codeSentSms' : 'factorProof.codeSentEmail')}
            </Text>
          ) : null}
          <Field
            testID="account-delete-code"
            label={t(kind === 'totp' ? 'factorProof.totpLabel' : 'factorProof.codeLabel')}
            value={state.code}
            onChangeText={state.setCode}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            maxLength={6}
          />
          {kind === 'code' ? (
            <Button
              testID="account-delete-resend"
              variant="ghost"
              title={state.sending ? t('factorProof.sending') : t('factorProof.resend')}
              disabled={state.sending}
              onPress={state.resend}
            />
          ) : null}
        </View>
      )}
      {state.error !== '' ? <Text className="text-sm text-destructive">{state.error}</Text> : null}
      {showMissing && state.proof == null ? (
        <Text testID="account-delete-proof-missing" className="text-sm text-destructive">
          {t('factorProof.confirmFirst')}
        </Text>
      ) : null}
    </View>
  );
}
