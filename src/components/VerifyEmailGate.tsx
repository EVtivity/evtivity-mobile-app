// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { AppState, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Mail } from '@/components/icons';
import { Button, Field, FormSuccess, Screen, Text, useToast } from '@/components/ui';
import { AuthHeader } from '@/components/AuthHeader';
import { api, ApiError, apiErrorMessage, formFieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { hsl } from '@/lib/theme';
import { validateEmail } from '@/lib/validation';

// The API sends one confirmation email a minute (and five a day) per driver.
export const RESEND_WAIT_SECONDS = 60;
export const CHECK_INTERVAL_MS = 5_000;

/** Counts down to 0 while the next email may not go out yet. */
function useWait(): [number, (seconds: number) => void] {
  const [wait, setWait] = React.useState(0);
  React.useEffect(() => {
    if (wait <= 0) return;
    const h = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(h);
  }, [wait]);
  return [wait, setWait];
}

/**
 * The step after sign-in while the driver has not confirmed the email address:
 * the API refuses everything else until then. It says where the link went,
 * sends it again, corrects a mistyped address, and opens the app by itself
 * once the link was opened. Mirrors the waiting page of the driver portal.
 */
export function VerifyEmailGate(): React.JSX.Element {
  const { t } = useTranslation();
  const toast = useToast();
  const driver = useAuth((s) => s.driver);
  const loadProfile = useAuth((s) => s.loadProfile);
  const logout = useAuth((s) => s.logout);
  const [wait, setWait] = useWait();
  const [busy, setBusy] = React.useState<'resend' | 'correct' | 'check' | null>(null);
  const [sent, setSent] = React.useState(false);
  const [correcting, setCorrecting] = React.useState(false);
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  // The link is opened in a mail app or on another device: ask until it was.
  React.useEffect(() => {
    const h = setInterval(() => {
      if (AppState.currentState === 'active') void loadProfile();
    }, CHECK_INTERVAL_MS);
    return () => clearInterval(h);
  }, [loadProfile]);

  const check = async (): Promise<void> => {
    setBusy('check');
    await loadProfile();
    setBusy(null);
    if (useAuth.getState().emailUnconfirmed) toast.show(t('auth.verifyEmailNotYet'), 'error');
  };

  const failed = (err: unknown): void => {
    if (err instanceof ApiError && err.code === 'ALREADY_VERIFIED') {
      void loadProfile();
      return;
    }
    if (err instanceof ApiError && err.status === 429) {
      setWait(Math.ceil(err.retryAfterSeconds ?? RESEND_WAIT_SECONDS));
    }
    setErrors(
      formFieldErrors(err, t, ['email', 'password']) ??
        (err instanceof ApiError && err.code === 'INVALID_PASSWORD'
          ? { password: apiErrorMessage(err, t) }
          : { form: apiErrorMessage(err, t) }),
    );
  };

  const resend = async (): Promise<void> => {
    setBusy('resend');
    setSent(false);
    setErrors({});
    try {
      await api.post('/v1/portal/auth/resend-verification', {});
      setSent(true);
      setWait(RESEND_WAIT_SECONDS);
    } catch (err) {
      failed(err);
    } finally {
      setBusy(null);
    }
  };

  const correct = async (): Promise<void> => {
    const next = email.trim();
    const emailError = validateEmail(next, t);
    if (emailError != null || password === '') {
      setErrors({
        ...(emailError != null ? { email: emailError } : {}),
        ...(password === '' ? { password: t('auth.passwordRequired') } : {}),
      });
      return;
    }
    setBusy('correct');
    setErrors({});
    try {
      await api.post('/v1/portal/auth/correct-email', { email: next, password });
      await loadProfile();
      toast.show(t('auth.correctEmailSent', { email: next }), 'success');
      setCorrecting(false);
      setSent(false);
      setEmail('');
      setPassword('');
      setWait(RESEND_WAIT_SECONDS);
    } catch (err) {
      failed(err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen scroll>
      <AuthHeader title={t('auth.verifyEmailTitle')} />
      <View testID="verify-email-gate" className="gap-4">
        <View className="items-center gap-3">
          <Mail size={44} color={hsl('primary')} />
          <Text className="text-center text-base leading-relaxed">
            {t('auth.verifyEmailWaiting', { email: driver?.pendingEmail ?? driver?.email ?? '' })}
          </Text>
          <Text variant="muted" className="text-center">
            {t('auth.verifyEmailWhy')}
          </Text>
        </View>
        {sent ? <FormSuccess message={t('auth.resendVerificationSuccess')} /> : null}
        {errors.form != null ? (
          <Text accessibilityRole="alert" className="text-center text-sm text-destructive">
            {errors.form}
          </Text>
        ) : null}
        <Button
          testID="verify-email-check"
          title={t('auth.verifyEmailDone')}
          loading={busy === 'check'}
          onPress={() => void check()}
        />
        <Button
          testID="verify-email-resend"
          variant="outline"
          title={
            wait > 0
              ? t('auth.resendVerificationCooldown', { seconds: wait })
              : t('auth.resendVerification')
          }
          disabled={wait > 0}
          loading={busy === 'resend'}
          onPress={() => void resend()}
        />
        {correcting ? (
          <View className="gap-3">
            <Field
              testID="verify-email-new"
              label={t('auth.email')}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              error={errors.email}
            />
            <Field
              testID="verify-email-password"
              label={t('auth.password')}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              error={errors.password}
            />
            <Button
              testID="verify-email-send"
              title={wait > 0 ? t('auth.sendLinkIn', { seconds: wait }) : t('auth.sendLink')}
              disabled={wait > 0}
              loading={busy === 'correct'}
              onPress={() => void correct()}
            />
          </View>
        ) : (
          <Button
            testID="verify-email-correct"
            variant="ghost"
            title={t('auth.correctEmail')}
            onPress={() => {
              setErrors({});
              setCorrecting(true);
            }}
          />
        )}
        <Button variant="ghost" title={t('auth.signOut')} onPress={() => void logout()} />
      </View>
    </Screen>
  );
}
