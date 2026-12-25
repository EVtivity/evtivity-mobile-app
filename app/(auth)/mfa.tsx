// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { usePrivateScreen } from '@/lib/use-private-screen';
import { useTranslation } from 'react-i18next';
import { Screen, Field, Button, FormSuccess, useToast } from '@/components/ui';
import { AuthHeader } from '@/components/AuthHeader';
import { AuthFooter } from '@/components/AuthFooter';
import { useAuth } from '@/lib/auth';
import { api, ApiError, apiErrorMessage } from '@/lib/api';

export default function MfaScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();
  const verifyMfa = useAuth((s) => s.verifyMfa);
  const pending = useAuth((s) => s.mfaPending);
  const status = useAuth((s) => s.status);
  const setMfaPending = useAuth((s) => s.setMfaPending);

  // Keep the one-time code off screenshots and the app switcher snapshot.
  usePrivateScreen();

  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [resent, setResent] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const [recovery, setRecovery] = React.useState(false);
  const toast = useToast();

  // Reached without a pending challenge (deep link or back navigation): bounce
  // to login rather than render a dead form. Not on the success path, where
  // verifyMfa clears the challenge AND authenticates — there the root navigator
  // redirects into the tabs.
  React.useEffect(() => {
    if (pending == null && status !== 'authenticated') router.replace('/(auth)/login');
  }, [pending, status, router]);

  const mfaToken = pending?.mfaToken ?? '';
  const method = pending?.method;
  const canResend = !recovery && (method === 'email' || method === 'sms');
  const methodLabel =
    method === 'totp'
      ? t('auth.mfaMethodTotp')
      : method === 'sms'
        ? t('auth.mfaMethodSms')
        : t('auth.mfaMethodEmail');

  const onVerify = async (): Promise<void> => {
    if (code.trim().length === 0) {
      setError(t(recovery ? 'auth.recoveryCodeRequired' : 'auth.codeRequired'));
      return;
    }
    setError(null);
    setResent(false);
    setLoading(true);
    try {
      const typed = code.trim();
      const left = await verifyMfa(
        mfaToken,
        recovery
          ? { recoveryCode: typed }
          : {
              code: typed,
              ...(pending?.challengeId != null ? { challengeId: pending.challengeId } : {}),
            },
      );
      if (left != null) toast.show(t('auth.recoveryCodesLeft', { count: left }));
      // Root navigator redirects on success.
    } catch (err) {
      setError(
        recovery && err instanceof ApiError && err.code === 'MFA_CODE_INVALID'
          ? t('auth.recoveryCodeInvalid')
          : apiErrorMessage(err, t),
      );
    } finally {
      setLoading(false);
    }
  };

  const onResend = async (): Promise<void> => {
    setResending(true);
    setResent(false);
    setError(null);
    try {
      const { challengeId } = await api.post<{ challengeId: number }>(
        '/v1/portal/auth/mfa/resend',
        { mfaToken },
        { auth: false },
      );
      // The resent code belongs to a new challenge: verify against its id.
      if (pending != null) setMfaPending({ ...pending, challengeId });
      setResent(true);
    } catch (err) {
      setError(apiErrorMessage(err, t));
    } finally {
      setResending(false);
    }
  };

  return (
    <Screen scroll>
      <AuthHeader
        title={t('auth.mfaTitle')}
        subtitle={
          recovery
            ? t('auth.recoveryCodeSubtitle')
            : pending?.sentTo != null
              ? t('auth.mfaCodeSentTo', { sentTo: pending.sentTo })
              : t('auth.mfaSubtitle', { method: methodLabel })
        }
      />
      <View className="gap-4">
        <Field
          // The keyboard type of a mounted field does not change on Android.
          key={recovery ? 'recovery' : 'code'}
          labelClassName="text-base"
          testID={recovery ? 'mfa-recovery-code' : 'mfa-code'}
          label={t(recovery ? 'auth.recoveryCodeLabel' : 'auth.mfaPrompt')}
          value={code}
          onChangeText={setCode}
          {...(recovery
            ? { autoCapitalize: 'none' as const, autoCorrect: false, maxLength: 32 }
            : {
                keyboardType: 'number-pad' as const,
                autoComplete: 'one-time-code' as const,
                maxLength: 6,
              })}
          autoFocus
          error={error ?? undefined}
        />
        {resent ? (
          <FormSuccess
            testID="mfa-resent"
            message={
              pending?.sentTo != null
                ? t('auth.mfaCodeResentTo', { sentTo: pending.sentTo })
                : t('auth.mfaCodeResent')
            }
          />
        ) : null}
        <Button
          testID="mfa-verify"
          title={t('auth.mfaVerify')}
          loading={loading}
          onPress={() => void onVerify()}
        />
        {canResend ? (
          <Button
            testID="mfa-resend"
            title={t('auth.mfaResend')}
            variant="ghost"
            loading={resending}
            onPress={() => void onResend()}
          />
        ) : null}
        <Button
          testID="mfa-switch"
          title={t(recovery ? 'auth.useVerificationCode' : 'auth.useRecoveryCode')}
          variant="ghost"
          onPress={() => {
            setRecovery(!recovery);
            setCode('');
            setError(null);
            setResent(false);
          }}
        />
      </View>
      <AuthFooter />
    </Screen>
  );
}
