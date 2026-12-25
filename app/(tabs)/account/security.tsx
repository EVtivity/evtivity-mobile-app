// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, Switch, Image } from 'react-native';
import { useTranslation } from 'react-i18next';
import { usePrivateScreen } from '@/lib/use-private-screen';
import * as Clipboard from 'expo-clipboard';
import {
  Screen,
  Text,
  Field,
  FormSuccess,
  Button,
  Card,
  Badge,
  Segmented,
  Sheet,
  BackButton,
  useToast,
  useApiErrorToast,
  useConfirm,
  usePortalNotice,
} from '@/components/ui';
import * as LocalAuthentication from 'expo-local-authentication';
import { PasswordRules } from '@/components/PasswordRules';
import { hsl } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { ApiError, apiErrorMessage, formFieldErrors, portalPageUrl } from '@/lib/api';
import { asksForPassword, driverHoldsFactor, PORTAL_SECURITY_PATH } from '@/lib/mfa';
import { useBranding } from '@/features/app-info';
import { validatePassword } from '@/lib/validation';
import { usePasswordPolicy, useWeakPasswordReply } from '@/features/password-policy';
import type { PasswordRule } from '@/lib/password-policy';
import {
  useChangePassword,
  useMfaStatus,
  useMfaSetup,
  useMfaConfirm,
  type MfaMethod,
} from '@/features/account';

const MFA_METHODS: MfaMethod[] = ['totp', 'email', 'sms'];

function isMfaMethod(value: string): value is MfaMethod {
  return (MFA_METHODS as string[]).includes(value);
}

function isWrongPassword(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'INVALID_PASSWORD';
}

export default function SecurityScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const toast = useToast();
  const showApiError = useApiErrorToast();
  const portalNotice = usePortalNotice();
  const confirm = useConfirm();

  // Password and MFA setup (including TOTP secrets) stay off screenshots.
  usePrivateScreen();

  const biometricEnabled = useAuth((s) => s.biometricEnabled);
  const setBiometricEnabled = useAuth((s) => s.setBiometricEnabled);

  const mfa = useMfaStatus();
  const changePassword = useChangePassword();
  const mfaSetup = useMfaSetup();
  const mfaConfirm = useMfaConfirm();
  const branding = useBranding();
  // The portal page for the MFA changes this app cannot make (they need a
  // fresh proof of a factor the driver holds).
  const portalSecurityUrl = portalPageUrl(branding.data?.portalUrl, PORTAL_SECURITY_PATH);

  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const policy = usePasswordPolicy();
  const weakPasswordReply = useWeakPasswordReply();
  // The rules a WEAK_PASSWORD reply named, cleared when the password changes.
  const [serverMissing, setServerMissing] = React.useState<PasswordRule[] | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  const onChangePassword = async (): Promise<void> => {
    const passwordError = validatePassword(newPassword, t, policy, serverMissing);
    if (passwordError != null) {
      setFieldErrors({ newPassword: passwordError });
      return;
    }
    setFieldErrors({});
    try {
      await changePassword.mutateAsync({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      toast.show(t('account.passwordChanged'), 'success');
    } catch (err) {
      const weakMissing = weakPasswordReply(err);
      if (weakMissing != null) {
        setServerMissing(weakMissing);
        setFieldErrors({
          newPassword:
            validatePassword(newPassword, t, policy, weakMissing) ?? t('auth.passwordWeak'),
        });
      } else {
        // At the field it belongs to, else as a message: never both.
        const details = isWrongPassword(err)
          ? { currentPassword: apiErrorMessage(err, t) }
          : formFieldErrors(err, t, ['currentPassword', 'newPassword']);
        if (details != null) setFieldErrors(details);
        else toast.show(apiErrorMessage(err, t), 'error');
      }
    }
  };

  // Without a screen lock on the phone the lock would open for everybody.
  const onToggleBiometric = async (on: boolean): Promise<void> => {
    if (on) {
      const level = await LocalAuthentication.getEnrolledLevelAsync();
      if (level === LocalAuthentication.SecurityLevel.NONE) {
        await confirm({
          title: t('account.biometricMissingTitle'),
          message: t('account.biometricMissing'),
          confirmText: t('common.ok'),
          notice: true,
        });
        return;
      }
    }
    await setBiometricEnabled(on);
  };

  const mfaEnabled = mfa.data?.mfaEnabled ?? false;
  // A driver with a factor (an MFA method or a passkey) adds or removes one in
  // the portal, which asks for that factor.
  const holdsFactor = driverHoldsFactor(mfa.data);
  const availableMethods = (mfa.data?.availableMethods ?? []).filter(isMfaMethod);

  // Setup flow state.
  const [setupVisible, setSetupVisible] = React.useState(false);
  const [selectedMethod, setSelectedMethod] = React.useState<MfaMethod>('totp');
  const [qrDataUri, setQrDataUri] = React.useState<string | undefined>(undefined);
  const [secret, setSecret] = React.useState<string | undefined>(undefined);
  const [challengeId, setChallengeId] = React.useState<number | undefined>(undefined);
  const [sentTo, setSentTo] = React.useState<string | undefined>(undefined);
  const [code, setCode] = React.useState('');
  // Adding the first factor takes the password, kept until the setup is done or closed.
  const needsPassword = asksForPassword(mfa.data);
  const [mfaPassword, setMfaPassword] = React.useState('');
  const [mfaPasswordError, setMfaPasswordError] = React.useState<string | undefined>(undefined);
  // An older server checks it only with the code: then it is asked for again beside the code.
  const [passwordAgain, setPasswordAgain] = React.useState(false);
  const proof =
    needsPassword && mfaPassword !== ''
      ? { proof: { kind: 'password' as const, password: mfaPassword } }
      : {};
  const passwordMissing = (): boolean => {
    if (!needsPassword || mfaPassword !== '') return false;
    setMfaPasswordError(t('auth.passwordRequired'));
    return true;
  };
  const closeSetup = (): void => {
    setSetupVisible(false);
    setCode('');
    setMfaPassword('');
    setMfaPasswordError(undefined);
    setPasswordAgain(false);
  };

  // Recovery codes from the MFA confirm, shown this once.
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[] | null>(null);

  const effectiveMethod: MfaMethod = availableMethods.includes(selectedMethod)
    ? selectedMethod
    : (availableMethods[0] ?? 'totp');

  const methodLabel = (method: string): string => {
    if (method === 'totp') return t('account.mfaTotp');
    if (method === 'email') return t('account.mfaEmail');
    if (method === 'sms') return t('account.mfaSms');
    return method;
  };

  const [resent, setResent] = React.useState(false);

  const onStartSetup = async (again = false): Promise<void> => {
    setResent(false);
    if (holdsFactor) {
      await portalNotice(t('account.mfaPortalSetup'), portalSecurityUrl);
      return;
    }
    if (passwordMissing()) return;
    setCode('');
    setQrDataUri(undefined);
    setSecret(undefined);
    setChallengeId(undefined);
    try {
      const result = await mfaSetup.mutateAsync({ method: effectiveMethod, ...proof });
      setQrDataUri(result.qrDataUri);
      setSecret(result.secret);
      setChallengeId(result.challengeId);
      setSentTo(result.sentTo);
      setSetupVisible(true);
      setResent(again);
    } catch (err) {
      if (isWrongPassword(err)) {
        setPasswordAgain(setupVisible);
        setMfaPasswordError(apiErrorMessage(err, t));
        return;
      }
      showApiError(err, {
        portalPath: PORTAL_SECURITY_PATH,
        portalMessage: t('account.mfaPortalSetup'),
      });
    }
  };

  const onConfirmSetup = async (): Promise<void> => {
    if (passwordMissing()) return;
    try {
      const reply = await mfaConfirm.mutateAsync({
        method: effectiveMethod,
        code: code.trim(),
        challengeId,
        ...proof,
      });
      closeSetup();
      if (reply.recoveryCodes != null && reply.recoveryCodes.length > 0) {
        setRecoveryCodes(reply.recoveryCodes);
      }
      await mfa.refetch();
      toast.show(t('account.mfaSetupSuccess'), 'success');
    } catch (err) {
      if (isWrongPassword(err)) {
        setPasswordAgain(true);
        setMfaPasswordError(apiErrorMessage(err, t));
        return;
      }
      showApiError(err, {
        portalPath: PORTAL_SECURITY_PATH,
        portalMessage: t('account.mfaPortalSetup'),
      });
    }
  };

  // Turning MFA off needs a fresh proof of a factor, which the portal asks for.
  const onDisable = (): void => {
    void portalNotice(t('account.mfaPortalDisable'), portalSecurityUrl);
  };

  const onCopyRecoveryCodes = async (): Promise<void> => {
    if (recoveryCodes == null) return;
    await Clipboard.setStringAsync(recoveryCodes.join('\n'));
    toast.show(t('account.recoveryCodesCopied'), 'success');
  };

  // The codes are shown once: closing without "I Saved Them" asks first.
  const onCloseRecoveryCodes = async (): Promise<void> => {
    const ok = await confirm({
      title: t('account.recoveryCodesCloseTitle'),
      message: t('account.recoveryCodesCloseMessage'),
      confirmText: t('common.close'),
      destructive: true,
    });
    if (ok) setRecoveryCodes(null);
  };

  return (
    <Screen scroll>
      <BackButton />
      <Text variant="h1" className="mb-4">
        {t('account.security')}
      </Text>

      <Card className="gap-4">
        <Text variant="h3">{t('account.changePassword')}</Text>
        <Field
          testID="security-current-password"
          label={t('auth.password')}
          value={currentPassword}
          onChangeText={(value) => {
            setCurrentPassword(value);
            setFieldErrors({});
          }}
          secureTextEntry
          autoComplete="current-password"
          error={fieldErrors.currentPassword}
        />
        <Field
          testID="security-new-password"
          label={t('account.newPassword')}
          value={newPassword}
          onChangeText={(value) => {
            setNewPassword(value);
            setServerMissing(null);
            setFieldErrors({});
          }}
          secureTextEntry
          autoComplete="new-password"
          error={fieldErrors.newPassword}
        />
        <PasswordRules
          password={newPassword}
          policy={policy}
          serverMissing={serverMissing}
          testID="security-password-rules"
        />
        <Button
          testID="security-change-password"
          title={t('account.changePassword')}
          loading={changePassword.isPending}
          disabled={currentPassword.length === 0 || newPassword.length === 0}
          onPress={() => void onChangePassword()}
        />
      </Card>

      <Card className="gap-3">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text variant="h3">{t('account.mfa')}</Text>
          <Badge
            label={mfaEnabled ? t('account.mfaEnabled') : t('account.mfaDisabled')}
            variant={mfaEnabled ? 'success' : 'secondary'}
          />
        </View>

        {mfaEnabled ? (
          <>
            {mfa.data?.mfaMethod != null ? (
              <View className="flex-row justify-between">
                <Text variant="muted">{t('account.mfaMethod')}</Text>
                <Text variant="label">{methodLabel(mfa.data.mfaMethod)}</Text>
              </View>
            ) : null}
            <Button
              testID="security-mfa-disable"
              title={t('account.mfaDisable')}
              variant="destructive"
              onPress={onDisable}
            />
          </>
        ) : (
          <>
            <Text variant="muted">{t('account.mfaSetupPrompt')}</Text>
            {availableMethods.length > 0 ? (
              <Segmented<MfaMethod>
                segments={availableMethods.map((m) => ({ value: m, label: methodLabel(m) }))}
                value={effectiveMethod}
                onChange={setSelectedMethod}
              />
            ) : null}
            {needsPassword ? (
              <Field
                testID="security-mfa-password"
                label={t('factorProof.passwordLabel')}
                helper={t('account.mfaPasswordHint')}
                value={mfaPassword}
                onChangeText={(value) => {
                  setMfaPassword(value);
                  setMfaPasswordError(undefined);
                }}
                secureTextEntry
                autoComplete="current-password"
                error={mfaPasswordError}
              />
            ) : null}
            <Button
              testID="security-mfa-setup"
              title={t('account.mfaSetup')}
              loading={mfaSetup.isPending}
              disabled={availableMethods.length === 0}
              onPress={() => void onStartSetup()}
            />
          </>
        )}
      </Card>

      <Card className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text variant="label">{t('account.biometricLock')}</Text>
          <Text variant="muted">{t('account.biometricLockHint')}</Text>
        </View>
        <Switch
          testID="security-biometric"
          accessibilityLabel={t('account.biometricLock')}
          value={biometricEnabled}
          onValueChange={(v) => void onToggleBiometric(v)}
          trackColor={{ true: hsl('primary'), false: hsl('muted') }}
        />
      </Card>

      <Sheet visible={setupVisible} onClose={closeSetup} title={methodLabel(effectiveMethod)}>
        {effectiveMethod === 'totp' ? (
          <View className="items-center gap-3">
            {qrDataUri != null ? (
              <Image source={{ uri: qrDataUri }} style={{ width: 200, height: 200 }} />
            ) : null}
            {secret != null ? (
              <Text selectable variant="muted" className="text-center">
                {secret}
              </Text>
            ) : null}
          </View>
        ) : (
          <>
            {resent ? (
              <FormSuccess
                testID="security-mfa-resent"
                message={
                  sentTo != null ? t('auth.mfaCodeResentTo', { sentTo }) : t('auth.mfaCodeResent')
                }
              />
            ) : (
              <Text testID="security-mfa-sent" variant="muted">
                {sentTo != null ? t('auth.mfaCodeSentTo', { sentTo }) : t('account.mfaCodeSent')}
              </Text>
            )}
            <Button
              testID="security-mfa-resend"
              title={t('auth.mfaResend')}
              variant="ghost"
              loading={mfaSetup.isPending}
              onPress={() => void onStartSetup(true)}
            />
          </>
        )}
        <Field
          testID="security-mfa-code"
          label={t('auth.mfaPrompt')}
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          maxLength={6}
        />
        {passwordAgain ? (
          <Field
            testID="security-mfa-password-again"
            label={t('factorProof.passwordLabel')}
            value={mfaPassword}
            onChangeText={(value) => {
              setMfaPassword(value);
              setMfaPasswordError(undefined);
            }}
            secureTextEntry
            autoComplete="current-password"
            error={mfaPasswordError}
          />
        ) : null}
        <Button
          title={t('auth.mfaVerify')}
          loading={mfaConfirm.isPending}
          disabled={code.trim().length === 0}
          onPress={() => void onConfirmSetup()}
        />
      </Sheet>

      <Sheet
        visible={recoveryCodes != null}
        onClose={() => void onCloseRecoveryCodes()}
        title={t('account.recoveryCodesTitle')}
      >
        <Text variant="muted">{t('account.recoveryCodesPrompt')}</Text>
        <View testID="security-recovery-codes" className="flex-row flex-wrap gap-2">
          {(recoveryCodes ?? []).map((c) => (
            <Text key={c} selectable variant="label" className="w-[47%]">
              {c}
            </Text>
          ))}
        </View>
        <Button
          testID="security-recovery-codes-copy"
          title={t('account.recoveryCodesCopy')}
          variant="outline"
          onPress={() => void onCopyRecoveryCodes()}
        />
        <Button
          testID="security-recovery-codes-saved"
          title={t('account.recoveryCodesSaved')}
          onPress={() => setRecoveryCodes(null)}
        />
      </Sheet>
    </Screen>
  );
}
