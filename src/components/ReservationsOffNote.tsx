// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Info } from '@/components/icons';
import { Card, Text } from '@/components/ui';
import { hsl } from '@/lib/theme';

/** Shown where a new reservation starts, while the operator has reservations off. */
export function ReservationsOffNote(): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Card flat testID="reservations-off" className="flex-row items-center gap-3">
      <Info size={20} color={hsl('mutedForeground')} />
      <Text variant="muted" className="flex-1">
        {t('reservations.newTurnedOff')}
      </Text>
    </Card>
  );
}
