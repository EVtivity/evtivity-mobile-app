// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Card, Text } from '@/components/ui';
import { ShieldCheck } from '@/components/icons';
import { hsl } from '@/lib/theme';
import { formatCurrency, formatEnergyWh } from '@/lib/format';
import { useFeatures } from '@/features/app-info';
import type { QrLimits } from '@/lib/qr-link';

function formatSeconds(seconds: number): string {
  const totalMin = Math.round(seconds / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${String(h)}h ${String(m)}m` : `${String(m)}m`;
}

/**
 * Shown on the station screen after a checked dynamic QR code: the scanned
 * connector, and the limits the driver set on the charger before the code
 * showed (C25.FR.03 to FR.06). The charger enforces them; the app only shows
 * them and never sends them with the start.
 */
export function QrCheckedCard({ limits }: { limits: QrLimits }): React.JSX.Element {
  const { t } = useTranslation();
  const currency = useFeatures().data?.currency;
  const rows: { label: string; value: string }[] = [];
  if (limits.maxEnergyWh != null) {
    rows.push({ label: t('charge.qrLink.limitEnergy'), value: formatEnergyWh(limits.maxEnergyWh) });
  }
  if (limits.maxTimeSeconds != null) {
    rows.push({ label: t('charge.qrLink.limitTime'), value: formatSeconds(limits.maxTimeSeconds) });
  }
  if (limits.maxCost != null) {
    rows.push({
      label: t('charge.qrLink.limitCost'),
      value:
        currency != null
          ? formatCurrency(Math.round(limits.maxCost * 100), currency)
          : String(limits.maxCost),
    });
  }
  return (
    <Card testID="qr-checked-card" className="gap-2">
      <View className="flex-row items-center gap-2">
        <ShieldCheck size={20} color={hsl('success')} />
        <Text weight="semibold" className="text-base text-foreground">
          {t('charge.qrLink.codeChecked')}
        </Text>
      </View>
      <Text className="text-sm text-muted-foreground">{t('charge.qrLink.codeCheckedBody')}</Text>
      {rows.length > 0 ? (
        <View className="gap-1 pt-1">
          <Text weight="semibold" className="text-sm text-muted-foreground">
            {t('charge.qrLink.limitsTitle')}
          </Text>
          {rows.map((row) => (
            <View key={row.label} className="flex-row justify-between">
              <Text className="text-sm text-foreground">{row.label}</Text>
              <Text weight="medium" className="text-sm text-foreground">
                {row.value}
              </Text>
            </View>
          ))}
          <Text className="text-xs text-muted-foreground">{t('charge.qrLink.limitsEnforced')}</Text>
        </View>
      ) : null}
    </Card>
  );
}
