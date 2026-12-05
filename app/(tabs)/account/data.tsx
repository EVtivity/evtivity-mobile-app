// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { useTranslation } from 'react-i18next';
import { BackButton, Card, Screen, Text } from '@/components/ui';
import { AccountDataActions } from '@/components/account/AccountDataActions';

/** Account > Your Data and Account: Download My Data and Delete Account. */
export default function AccountDataScreen(): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Screen scroll>
      <BackButton />
      <Text variant="h1" className="mb-4">
        {t('accountData.title')}
      </Text>
      <Card>
        <AccountDataActions />
      </Card>
    </Screen>
  );
}
