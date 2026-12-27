// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, Pressable } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  Screen,
  Text,
  Field,
  Button,
  Card,
  Segmented,
  Sheet,
  BackButton,
  useToast,
  usePortalNotice,
  OptionRow,
} from '@/components/ui';
import { timezoneLabel, timezoneOptions } from '@/lib/timezone-options.generated';
import { useAuth } from '@/lib/auth';
import { ApiError, apiErrorMessage, getApiErrorFieldDetails, portalPageUrl } from '@/lib/api';
import { driverHoldsFactor, PORTAL_PERSONAL_PATH } from '@/lib/mfa';
import { useMfaStatus, useUpdateProfile } from '@/features/account';
import { useBranding } from '@/features/app-info';
import { useCompanyPriceDisplay } from '@/features/price-display';
import { enabledLanguageOptions, setAppLanguage, LANGUAGE_LABELS } from '@/lib/i18n';
import type { LanguageCode } from '@/lib/config';
import type { PriceDisplay } from '@/lib/price-display';
import { parseUiTheme, UI_THEMES, useUiTheme, type UiTheme } from '@/lib/ui-theme';
import { formatPhoneAsTyped, formatPhoneForField, phoneForCountry } from '@/lib/phone.generated';

// Brand-configured languages, in display order.
const LANGUAGE_OPTIONS = enabledLanguageOptions();

type DistanceUnit = 'miles' | 'km';

const UI_THEME_LABEL_KEYS: Record<UiTheme, { label: string; description: string }> = {
  default: { label: 'account.uiThemeDefault', description: 'account.uiThemeDefaultDescription' },
  soft: { label: 'account.uiThemeSoft', description: 'account.uiThemeSoftDescription' },
  'high-contrast': {
    label: 'account.uiThemeHighContrast',
    description: 'account.uiThemeHighContrastDescription',
  },
};

/** The longest name the API takes. */
const NAME_MAX_LENGTH = 100;

export default function PersonalInfoScreen(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const driver = useAuth((s) => s.driver);
  const updateProfile = useUpdateProfile();
  const portalNotice = usePortalNotice();
  // A driver with a factor proves it to change the phone number (SMS codes go
  // there), which this app does not do: the change is made in the portal.
  const mfa = useMfaStatus();
  const branding = useBranding();

  const [firstName, setFirstName] = React.useState(driver?.firstName ?? '');
  const [lastName, setLastName] = React.useState(driver?.lastName ?? '');
  const country = branding.data?.country ?? null;
  // The phone field is grouped for the company country; null shows the stored number.
  const [phoneText, setPhoneText] = React.useState<string | null>(null);
  const storedPhone = driver?.phone ?? '';
  const phone = phoneText ?? (storedPhone === '' ? '' : formatPhoneForField(storedPhone, country));
  const phoneE164 = phoneForCountry(phone, country);
  const [language, setLanguage] = React.useState(driver?.language ?? 'en');
  const [timezone, setTimezone] = React.useState(driver?.timezone ?? '');
  const [distanceUnit, setDistanceUnit] = React.useState<DistanceUnit>(
    driver?.distanceUnit === 'km' ? 'km' : 'miles',
  );
  // Null follows the company setting.
  const [priceDisplay, setPriceDisplay] = React.useState<PriceDisplay | null>(
    driver?.priceDisplay ?? null,
  );
  const companyPriceDisplay = useCompanyPriceDisplay();
  // The theme in use: the account's, else the device's copy (an older API).
  const appliedUiTheme = useUiTheme((s) => s.theme);
  const setAppliedUiTheme = useUiTheme((s) => s.setTheme);
  const accountHasUiTheme = driver?.uiTheme != null;
  const savedUiTheme = accountHasUiTheme ? parseUiTheme(driver?.uiTheme) : appliedUiTheme;
  const [uiTheme, setUiTheme] = React.useState<UiTheme>(savedUiTheme);
  const [themePickerVisible, setThemePickerVisible] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [langPickerVisible, setLangPickerVisible] = React.useState(false);
  const [pricePickerVisible, setPricePickerVisible] = React.useState(false);
  const [timezonePickerVisible, setTimezonePickerVisible] = React.useState(false);

  const languageLabel = LANGUAGE_LABELS[language as LanguageCode] ?? language;

  const priceDisplayValueLabel = (value: PriceDisplay): string =>
    t(value === 'gross' ? 'account.priceDisplayGross' : 'account.priceDisplayNet');
  const priceDisplayOptions: { value: PriceDisplay | null; label: string }[] = [
    {
      value: null,
      label: t('account.priceDisplayDefault', {
        // "..." until the company setting has loaded.
        value: companyPriceDisplay == null ? '...' : priceDisplayValueLabel(companyPriceDisplay),
      }),
    },
    { value: 'gross', label: priceDisplayValueLabel('gross') },
    { value: 'net', label: priceDisplayValueLabel('net') },
  ];
  const priceDisplayLabel =
    priceDisplayOptions.find((o) => o.value === priceDisplay)?.label ?? t('common.na');

  const onSave = async (): Promise<void> => {
    const nameErrors: Record<string, string> = {};
    for (const [field, name] of Object.entries({ firstName, lastName })) {
      if (name.trim() === '') nameErrors[field] = t('fieldErrors.required');
      else if (name.trim().length > NAME_MAX_LENGTH) {
        nameErrors[field] = t('fieldErrors.tooLong', { n: NAME_MAX_LENGTH });
      }
    }
    setFieldErrors(nameErrors);
    if (Object.keys(nameErrors).length > 0) return;
    const input: Parameters<typeof updateProfile.mutateAsync>[0] = {};
    if (firstName.trim() !== (driver?.firstName ?? '')) input.firstName = firstName.trim();
    if (lastName.trim() !== (driver?.lastName ?? '')) input.lastName = lastName.trim();
    // Sent in E.164: a national number takes the company country code.
    const phoneToSend = phone.trim() === '' ? '' : (phoneE164 ?? phone.trim());
    if (phoneToSend !== storedPhone) input.phone = phoneToSend;
    if (phone.trim() !== '' && phoneE164 == null) {
      setFieldErrors({ phone: t('account.phoneInvalid') });
      return;
    }
    if (language !== (driver?.language ?? '')) input.language = language;
    if (timezone.trim() !== (driver?.timezone ?? '')) input.timezone = timezone.trim();
    if (distanceUnit !== driver?.distanceUnit) input.distanceUnit = distanceUnit;
    if (priceDisplay !== (driver?.priceDisplay ?? null)) input.priceDisplay = priceDisplay;
    // An API before v0.1.51 has no theme field: the choice then stays on the device.
    if (accountHasUiTheme && uiTheme !== savedUiTheme) input.uiTheme = uiTheme;

    if (input.phone !== undefined && driverHoldsFactor(mfa.data)) {
      const message = t('account.phonePortalChange');
      setFieldErrors({ phone: message });
      await portalNotice(message, portalPageUrl(branding.data?.portalUrl, PORTAL_PERSONAL_PATH));
      return;
    }

    try {
      await updateProfile.mutateAsync(input);
      // Apply the new UI language and theme only once the preference is saved.
      if (input.language != null) await setAppLanguage(language);
      if (uiTheme !== appliedUiTheme) setAppliedUiTheme(uiTheme);
      // In the language just chosen, which this render does not know yet.
      toast.show(i18n.t('common.saved'), 'success');
    } catch (err) {
      if (err instanceof ApiError && err.portalUrl != null) {
        // A phone change the server sends to the portal. Its message is
        // English: say it in the app language, under the field too.
        const message = t('account.phonePortalChange');
        setFieldErrors({ phone: message });
        await portalNotice(message, portalPageUrl(err.portalUrl, PORTAL_PERSONAL_PATH));
      } else {
        const errors = getApiErrorFieldDetails(err, t);
        // An invalid number names the phone field: say why in the app language.
        if (errors.phone != null) errors.phone = t('account.phoneInvalid');
        setFieldErrors(errors);
        toast.show(errors.phone ?? apiErrorMessage(err, t), 'error');
      }
    }
  };

  return (
    <Screen scroll>
      <BackButton />
      <Text variant="h1" className="mb-4">
        {t('account.personalInfo')}
      </Text>

      <View className="gap-4">
        <Field
          testID="personal-firstName"
          label={t('auth.firstName')}
          value={firstName}
          onChangeText={setFirstName}
          autoCapitalize="words"
          error={fieldErrors.firstName}
        />
        <Field
          testID="personal-lastName"
          label={t('auth.lastName')}
          value={lastName}
          onChangeText={setLastName}
          autoCapitalize="words"
          error={fieldErrors.lastName}
        />
        <Field
          testID="personal-phone"
          label={t('account.phone')}
          value={phone}
          onChangeText={(next) => {
            // Deleting keeps the text, so a grouping character never blocks a backspace.
            setPhoneText(next.length > phone.length ? formatPhoneAsTyped(next, country) : next);
          }}
          onBlur={() => {
            setPhoneText(formatPhoneForField(phone, country));
          }}
          keyboardType="phone-pad"
          autoComplete="tel"
          error={fieldErrors.phone}
        />
        {driver?.email != null ? (
          <Field label={t('auth.email')} value={driver.email} editable={false} />
        ) : null}
      </View>

      <Card className="gap-4">
        <Text variant="h3">{t('account.preferences')}</Text>

        <View className="gap-2">
          <Text variant="label">{t('account.language')}</Text>
          <Pressable
            testID="personal-language"
            onPress={() => setLangPickerVisible(true)}
            className="rounded-xl border border-border bg-card px-4 py-3"
          >
            <Text variant="label">{languageLabel}</Text>
          </Pressable>
        </View>

        <View className="gap-2">
          <Text variant="label">{t('account.uiTheme')}</Text>
          <Pressable
            testID="personal-ui-theme"
            accessibilityRole="button"
            onPress={() => setThemePickerVisible(true)}
            className="rounded-xl border border-border bg-card px-4 py-3"
          >
            <Text variant="label">{t(UI_THEME_LABEL_KEYS[uiTheme].label)}</Text>
          </Pressable>
          <Text testID="personal-ui-theme-description" variant="muted" className="text-xs">
            {t(UI_THEME_LABEL_KEYS[uiTheme].description)}
          </Text>
        </View>

        <View className="gap-2">
          <Text variant="label">{t('account.distanceUnit')}</Text>
          <Segmented
            segments={[
              { value: 'miles', label: t('account.unitMiles') },
              { value: 'km', label: t('account.unitKm') },
            ]}
            value={distanceUnit}
            onChange={setDistanceUnit}
          />
        </View>

        <View className="gap-2">
          <Text variant="label">{t('account.priceDisplay')}</Text>
          <Pressable
            testID="personal-price-display"
            accessibilityRole="button"
            accessibilityHint={t('account.priceDisplayHelper')}
            onPress={() => setPricePickerVisible(true)}
            className="rounded-xl border border-border bg-card px-4 py-3"
          >
            <Text variant="label">{priceDisplayLabel}</Text>
          </Pressable>
          <Text variant="muted" className="text-xs">
            {t('account.priceDisplayHelper')}
          </Text>
        </View>

        <View className="gap-2">
          <Text variant="label">{t('account.timezone')}</Text>
          <Pressable
            testID="personal-timezone"
            accessibilityRole="button"
            onPress={() => setTimezonePickerVisible(true)}
            className="rounded-xl border border-border bg-card px-4 py-3"
          >
            <Text variant="label">{timezoneLabel(timezone, i18n.language)}</Text>
          </Pressable>
          <Text variant="muted" className="text-xs">
            {t('account.timezoneHelper')}
          </Text>
        </View>
      </Card>

      <Button
        testID="personal-save"
        title={t('common.save')}
        loading={updateProfile.isPending}
        onPress={() => void onSave()}
      />

      <Sheet
        visible={langPickerVisible}
        onClose={() => setLangPickerVisible(false)}
        title={t('account.language')}
      >
        {LANGUAGE_OPTIONS.map((l) => (
          <OptionRow
            key={l.code}
            label={l.label}
            selected={l.code === language}
            onPress={() => {
              // Remember the choice; the UI language switches on Save.
              setLanguage(l.code);
              setLangPickerVisible(false);
            }}
          />
        ))}
      </Sheet>

      <Sheet
        visible={themePickerVisible}
        onClose={() => setThemePickerVisible(false)}
        title={t('account.uiTheme')}
      >
        {UI_THEMES.map((value) => (
          <OptionRow
            key={value}
            testID={`personal-ui-theme-${value}`}
            label={t(UI_THEME_LABEL_KEYS[value].label)}
            description={t(UI_THEME_LABEL_KEYS[value].description)}
            selected={value === uiTheme}
            onPress={() => {
              // Remember the choice. It is saved with the profile on Save.
              setUiTheme(value);
              setThemePickerVisible(false);
            }}
          />
        ))}
      </Sheet>

      <Sheet
        visible={pricePickerVisible}
        onClose={() => setPricePickerVisible(false)}
        title={t('account.priceDisplay')}
      >
        {priceDisplayOptions.map((o) => (
          <OptionRow
            key={o.value ?? 'default'}
            testID={`personal-price-display-${o.value ?? 'default'}`}
            label={o.label}
            selected={o.value === priceDisplay}
            onPress={() => {
              // Remember the choice. It is saved with the profile on Save.
              setPriceDisplay(o.value);
              setPricePickerVisible(false);
            }}
          />
        ))}
      </Sheet>

      <Sheet
        visible={timezonePickerVisible}
        onClose={() => setTimezonePickerVisible(false)}
        title={t('account.timezone')}
      >
        {timezoneOptions(i18n.language, timezone).map((o) => (
          <OptionRow
            key={o.value}
            testID={`personal-timezone-${o.value}`}
            label={o.label}
            selected={o.value === timezone}
            onPress={() => {
              // Remember the choice. It is saved with the profile on Save.
              setTimezone(o.value);
              setTimezonePickerVisible(false);
            }}
          />
        ))}
      </Sheet>
    </Screen>
  );
}
