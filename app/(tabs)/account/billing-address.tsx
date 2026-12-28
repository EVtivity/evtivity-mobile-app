// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  Screen,
  Text,
  Field,
  Button,
  Card,
  Spinner,
  BackButton,
  LoadError,
  useToast,
} from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { apiErrorMessage, formFieldErrors } from '@/lib/api';
import { isMemberBilled } from '@/lib/fleet-billing';
import {
  BILLING_ADDRESS_FIELDS,
  isBillingAddressEmpty,
  toBillingAddressBody,
  toBillingAddressForm,
  type BillingAddressForm,
  type DriverBillingAddress,
} from '@/lib/billing-address';
import { useDriverBillingAddress, useUpdateBillingAddress } from '@/features/account';
import { useFormEdits } from '@/lib/form-edits';
import { useFleetEnabled } from '@/features/app-info';
import { Redirect } from 'expo-router';

function AddressForm({
  address,
}: {
  address: DriverBillingAddress | undefined;
}): React.JSX.Element {
  const { t } = useTranslation();
  const toast = useToast();
  const driver = useAuth((s) => s.driver);
  const update = useUpdateBillingAddress();

  const form = useFormEdits<BillingAddressForm>(toBillingAddressForm(address), driver?.id ?? '');
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  const onSave = async (): Promise<void> => {
    setFieldErrors({});
    try {
      await update.mutateAsync(toBillingAddressBody(form.changed));
      form.saved(form.values);
      toast.show(t('billingAddress.updated'), 'success');
    } catch (err) {
      const errors = formFieldErrors(
        err,
        t,
        BILLING_ADDRESS_FIELDS.map((f) => f.key),
      );
      if (errors != null) setFieldErrors(errors);
      toast.show(
        errors != null ? t('billingAddress.updateFailed') : apiErrorMessage(err, t),
        'error',
      );
    }
  };

  const fullName = `${driver?.firstName ?? ''} ${driver?.lastName ?? ''}`.trim();

  return (
    <View className="gap-4">
      {BILLING_ADDRESS_FIELDS.map(({ key, label, maxLength, autoComplete }) => (
        <Field
          key={key}
          testID={`billing-address-${key}`}
          label={t(`billingAddress.${label}`)}
          value={form.values[key]}
          onChangeText={(v) => form.set(key, v)}
          maxLength={maxLength}
          autoComplete={autoComplete}
          autoCapitalize="words"
          error={fieldErrors[key]}
          {...(key === 'billingName'
            ? {
                helper: t('billingAddress.nameHelp'),
                ...(fullName !== '' ? { placeholder: fullName } : {}),
              }
            : {})}
        />
      ))}
      <Button
        testID="billing-address-save"
        title={t('common.save')}
        loading={update.isPending}
        onPress={() => void onSave()}
      />
    </View>
  );
}

// The bill-to block of the member invoices a fleet addresses to the driver
// (PATCH /v1/portal/driver/billing-address). A blank field clears it.
export default function BillingAddressScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const { address, billing, query } = useDriverBillingAddress();
  const fleetEnabled = useFleetEnabled();
  const showNudge = isMemberBilled(billing) && isBillingAddressEmpty(address);

  // A billing address is a fleet feature: a link here goes back to Account
  // while fleet management is off (the API refuses the change then too).
  if (!fleetEnabled) return <Redirect href="/account" />;

  return (
    <Screen scroll>
      <BackButton />
      <Text variant="h1" className="mb-1">
        {t('billingAddress.title')}
      </Text>
      <Text variant="muted" className="mb-4">
        {t('billingAddress.description')}
      </Text>

      {showNudge ? (
        <Card testID="billing-address-nudge" flat>
          <Text className="text-sm text-muted-foreground">{t('billingAddress.nudge')}</Text>
        </Card>
      ) : null}

      {query.isLoading ? (
        <Spinner />
      ) : query.data == null ? (
        // Never an empty form over an address that could not be read.
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <AddressForm address={address} />
      )}
    </Screen>
  );
}
