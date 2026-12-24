// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, apiErrorMessage } from '@/lib/api';
import { Button } from './Button';
import { EmptyState } from './EmptyState';

/**
 * What a screen shows when its data could not be read and it has none to keep:
 * the reason, and Retry. Never shown over values the app already has (then the
 * ConnectionNotice says how old they are), and an empty list never stands for a
 * list that could not be read.
 */
export function LoadError({
  error,
  onRetry,
  testID = 'load-error-retry',
  notFound,
}: {
  error: unknown;
  onRetry: () => void;
  testID?: string;
  /** Shown instead for a page that does not exist (404), where Retry never helps. */
  notFound?: React.ReactElement;
}): React.JSX.Element {
  const { t } = useTranslation();
  if (notFound != null && error instanceof ApiError && error.status === 404) return notFound;
  return (
    <EmptyState
      title={apiErrorMessage(error, t)}
      action={<Button testID={testID} title={t('common.retry')} onPress={onRetry} />}
    />
  );
}
