// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Pressable, View } from 'react-native';
import { Check } from '@/components/icons';
import { cn } from '@/lib/cn';
import { hsl } from '@/lib/theme';
import { Text } from './Text';

/** One choice of a list in a Sheet, with a check on the chosen one. */
export function OptionRow({
  label,
  description,
  left,
  selected,
  onPress,
  testID,
}: {
  label: string;
  description?: string;
  left?: React.ReactNode;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}): React.JSX.Element {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      className={cn(
        'min-h-12 flex-row items-center gap-3 rounded-xl px-3 py-2 active:opacity-70',
        selected && 'bg-muted',
      )}
    >
      {left ?? null}
      <View className="flex-1">
        <Text weight={selected ? 'semibold' : 'medium'} className="text-[15px]">
          {label}
        </Text>
        {description != null ? (
          <Text variant="muted" className="text-xs">
            {description}
          </Text>
        ) : null}
      </View>
      {selected ? <Check size={18} color={hsl('primary')} /> : null}
    </Pressable>
  );
}
