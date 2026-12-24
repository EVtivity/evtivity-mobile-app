// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button, EmptyState, Screen } from '@/components/ui';

/** A link that leads to no page of the app, in place of Expo Router's own page. */
export default function NotFoundScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <Screen edges={['top', 'bottom']} className="justify-center">
      <EmptyState
        title={t('common.pageNotFoundTitle')}
        description={t('common.pageNotFoundBody')}
        action={
          <Button
            testID="not-found-home"
            title={t('common.goHome')}
            onPress={() => router.replace('/')}
          />
        }
      />
    </Screen>
  );
}
