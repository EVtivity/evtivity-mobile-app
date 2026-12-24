// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Pressable, View } from 'react-native';
import { Link, Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as WebBrowser from 'expo-web-browser';
import { Screen, Field, Button, Text, Spinner, EmptyState, Checkbox } from '@/components/ui';
import { ExternalLink } from '@/components/icons';
import { AuthHeader } from '@/components/AuthHeader';
import { AuthFooter } from '@/components/AuthFooter';
import { PasswordRules } from '@/components/PasswordRules';
import { useAuth } from '@/lib/auth';
import { currentAppLanguage } from '@/lib/i18n';
import { ApiError, apiErrorMessage, formFieldErrors, webUrl } from '@/lib/api';
import { validateEmail, validatePassword } from '@/lib/validation';
import { usePasswordPolicy, useWeakPasswordReply } from '@/features/password-policy';
import { useBranding, useRegistrationStatus } from '@/features/app-info';
import { useCurrentLegalVersions } from '@/features/legal';
import { resolveLegalUrls } from '@/lib/config';
import { hsl } from '@/lib/theme';
import { legalAcceptancesFor, legalDocumentName, legalDocumentUrl } from '@/lib/legal';
import type { PasswordRule } from '@/lib/password-policy';

export default function RegisterScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();
  const register = useAuth((s) => s.register);
  const registration = useRegistrationStatus();
  // What a new account owes: one unchecked box per document, sent with the request.
  const legal = useCurrentLegalVersions(currentAppLanguage());
  const { data: branding } = useBranding();
  const legalUrls = resolveLegalUrls(branding?.portalUrl);
  // Keyed by version id: a newer version loaded while the form is open shows unchecked.
  const [legalChecked, setLegalChecked] = React.useState<ReadonlySet<string>>(new Set());

  const [firstName, setFirstName] = React.useState('');
  const [lastName, setLastName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const policy = usePasswordPolicy();
  const weakPasswordReply = useWeakPasswordReply();
  const [password, setPassword] = React.useState('');
  // The rules a WEAK_PASSWORD reply named, cleared when the password changes.
  const [serverMissing, setServerMissing] = React.useState<PasswordRule[] | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [loading, setLoading] = React.useState(false);
  // Set once the API accepted the request: the screen then asks to check the inbox.
  const [submittedEmail, setSubmittedEmail] = React.useState<string | null>(null);

  // A message about a field goes as soon as the driver changes the field.
  const edit =
    (field: string, set: (value: string) => void) =>
    (value: string): void => {
      set(value);
      setFieldErrors(({ [field]: _done, ...rest }) => rest);
    };

  const onSubmit = async (): Promise<void> => {
    const trimmedEmail = email.trim();
    const errs: Record<string, string> = {};
    if (firstName.trim().length === 0) errs.firstName = t('auth.firstNameRequired');
    if (lastName.trim().length === 0) errs.lastName = t('auth.lastNameRequired');
    const emailError = validateEmail(email, t);
    if (emailError != null) errs.email = emailError;
    const passwordError = validatePassword(password, t, policy, serverMissing);
    if (passwordError != null) errs.password = passwordError;
    const owed = legal.data?.owed ?? [];
    for (const doc of owed) {
      if (!legalChecked.has(doc.versionId)) {
        errs[`legal.${doc.key}`] = t(
          doc.requirement === 'accept' ? 'legal.acceptRequired' : 'legal.acknowledgeRequired',
        );
      }
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setLoading(true);
    try {
      // Same answer for a new and a known email, and no sign-in: the driver
      // opens the emailed link, then signs in.
      await register({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: trimmedEmail,
        password,
        language: currentAppLanguage(),
        ...(owed.length > 0 ? { legalAcceptances: legalAcceptancesFor(owed) } : {}),
      });
      setSubmittedEmail(trimmedEmail);
    } catch (err) {
      const details = formFieldErrors(err, t, ['firstName', 'lastName', 'email', 'password']);
      const weakMissing = weakPasswordReply(err);
      if (
        err instanceof ApiError &&
        (err.code === 'LEGAL_ACCEPTANCE_REQUIRED' || err.code === 'LEGAL_DOCUMENT_VERSION_STALE')
      ) {
        // A version was published since the form loaded (400 before the request
        // was taken, 409 while it was recorded): clear the answers and read the
        // documents again.
        setLegalChecked(new Set());
        void legal.refetch();
        setFieldErrors({ legal: apiErrorMessage(err, t) });
      } else if (weakMissing != null) {
        setServerMissing(weakMissing);
        setFieldErrors({
          password: validatePassword(password, t, policy, weakMissing) ?? apiErrorMessage(err, t),
        });
      } else if (details != null) {
        setFieldErrors(details);
      } else {
        // Non-field errors map through apiErrorMessage so a network failure shows
        // the friendly offline copy, not the raw "Network request failed".
        setFieldErrors({ email: apiErrorMessage(err, t) });
      }
    } finally {
      setLoading(false);
    }
  };

  if (submittedEmail != null) {
    return (
      <Screen scroll>
        <AuthHeader title={t('auth.registerCheckEmailTitle')} />
        <View className="gap-4">
          <Text testID="register-check-email" className="text-base text-muted-foreground">
            {t('auth.registerCheckEmail', { email: submittedEmail })}
          </Text>
          <Button
            testID="register-back-to-login"
            title={t('auth.backToLogin')}
            onPress={() => router.replace('/(auth)/login')}
          />
        </View>
        <AuthFooter />
      </Screen>
    );
  }

  // A closed portal sends the visit back to sign-in instead of a form the API
  // refuses. Checked after the confirmation above, so a driver who already
  // registered keeps it.
  if (registration.state === 'closed') return <Redirect href="/(auth)/login" />;

  // The form shows only once the features confirm registration is open and
  // the legal documents a new account owes are known.
  if (registration.state !== 'open' || legal.data == null) {
    const loading = registration.state === 'loading' || legal.isLoading;
    return (
      <Screen scroll>
        <AuthHeader title={t('auth.createAccount')} />
        {loading ? (
          <Spinner />
        ) : (
          <EmptyState
            title={
              legal.error instanceof ApiError
                ? apiErrorMessage(legal.error, t)
                : t('common.somethingWrong')
            }
            action={
              <Button
                testID="register-retry"
                title={t('common.retry')}
                onPress={() => {
                  registration.retry();
                  if (legal.isError) void legal.refetch();
                }}
              />
            }
          />
        )}
        <View className="mt-8 flex-row justify-center gap-1">
          <Link href="/(auth)/login">
            <Text weight="semibold" className="text-base text-primary">
              {t('auth.backToLogin')}
            </Text>
          </Link>
        </View>
        <AuthFooter />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <AuthHeader title={t('auth.createAccount')} />
      <View className="gap-4">
        <Field
          labelClassName="text-base"
          testID="register-firstName"
          label={t('auth.firstName')}
          value={firstName}
          onChangeText={edit('firstName', setFirstName)}
          autoCapitalize="words"
          error={fieldErrors.firstName}
        />
        <Field
          labelClassName="text-base"
          testID="register-lastName"
          label={t('auth.lastName')}
          value={lastName}
          onChangeText={edit('lastName', setLastName)}
          autoCapitalize="words"
          error={fieldErrors.lastName}
        />
        <Field
          labelClassName="text-base"
          testID="register-email"
          label={t('auth.email')}
          value={email}
          onChangeText={edit('email', setEmail)}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
          error={fieldErrors.email}
        />
        <Field
          labelClassName="text-base"
          testID="register-password"
          label={t('auth.password')}
          value={password}
          onChangeText={(value) => {
            edit('password', setPassword)(value);
            setServerMissing(null);
          }}
          secureTextEntry
          autoComplete="new-password"
          error={fieldErrors.password}
        />
        <PasswordRules password={password} policy={policy} serverMissing={serverMissing} />
        {/* The owed documents in the operator's order, each named as the API names it. */}
        {legal.data.owed.map((doc) => {
          const name = legalDocumentName(doc.key, legal.data.documents);
          // Operator-provided: only an http(s) URL opens.
          const url = webUrl(legalDocumentUrl(doc.key, legalUrls, branding?.portalUrl)) ?? '';
          const error = fieldErrors[`legal.${doc.key}`];
          return (
            <View key={doc.key} className="gap-1">
              <Checkbox
                testID={`register-legal-${doc.key}`}
                checked={legalChecked.has(doc.versionId)}
                error={error != null}
                onChange={(value) => {
                  const next = new Set(legalChecked);
                  if (value) next.add(doc.versionId);
                  else next.delete(doc.versionId);
                  setLegalChecked(next);
                  setFieldErrors(({ [`legal.${doc.key}`]: _done, ...rest }) => rest);
                }}
                label={
                  doc.requirement === 'accept'
                    ? t('legal.acceptDocument', { document: name })
                    : t('legal.acknowledgeDocument', { document: name })
                }
              >
                {url !== '' ? (
                  <Pressable
                    testID={`register-legal-link-${doc.key}`}
                    accessibilityRole="link"
                    accessibilityLabel={name}
                    hitSlop={8}
                    onPress={() => void WebBrowser.openBrowserAsync(url)}
                  >
                    <ExternalLink size={18} color={hsl('primary')} />
                  </Pressable>
                ) : null}
              </Checkbox>
              {error != null ? <Text className="text-[13px] text-destructive">{error}</Text> : null}
            </View>
          );
        })}
        {fieldErrors.legal != null ? (
          <Text testID="register-legal-error" className="text-[13px] text-destructive">
            {fieldErrors.legal}
          </Text>
        ) : null}
        <Button
          testID="register-submit"
          title={t('auth.createAccount')}
          loading={loading}
          onPress={() => void onSubmit()}
        />
      </View>
      <View className="mt-8 flex-row justify-center gap-1">
        <Text className="text-base text-muted-foreground">{t('auth.haveAccount')}</Text>
        <Link href="/(auth)/login">
          <Text weight="semibold" className="text-base text-primary">
            {t('auth.signIn')}
          </Text>
        </Link>
      </View>
      <AuthFooter />
    </Screen>
  );
}
