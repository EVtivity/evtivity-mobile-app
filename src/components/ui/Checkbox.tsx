// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Pressable, View } from 'react-native';
import { Check } from '@/components/icons';
import { cn } from '@/lib/cn';
import { hsl } from '@/lib/theme';
import { Text } from './Text';

/**
 * A yes or no answer the driver gives by ticking a box (starts unchecked).
 * The whole row toggles it; `children` follow the label, for a link that
 * opens a document without ticking the box.
 */
export function Checkbox({
  checked,
  onChange,
  label,
  error,
  testID,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  /** The answer is missing: the box shows the error color. */
  error?: boolean;
  testID?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <View className="flex-row items-start gap-3">
      <Pressable
        testID={testID}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={label}
        hitSlop={8}
        onPress={() => onChange(!checked)}
        className="flex-1 flex-row items-start gap-3"
      >
        <View
          className={cn(
            'mt-0.5 h-5 w-5 items-center justify-center rounded border-2',
            checked ? 'border-primary bg-primary' : 'border-muted-foreground',
            error === true && !checked ? 'border-destructive' : undefined,
          )}
        >
          {checked ? <Check size={14} color={hsl('primaryForeground')} weight="bold" /> : null}
        </View>
        <Text className="flex-1 text-sm leading-5">{label}</Text>
      </Pressable>
      {children}
    </View>
  );
}
