// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, Pressable } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from './Text';
import { Input } from './Input';
import { Eye, EyeSlash } from '@/components/icons';
import { cn } from '@/lib/cn';
import { hsl } from '@/lib/theme';
import type { TextInputProps } from 'react-native';

interface FieldProps extends TextInputProps {
  label: string;
  error?: string;
  helper?: string;
  labelClassName?: string;
}

export function Field({
  label,
  error,
  helper,
  labelClassName,
  className,
  ...inputProps
}: FieldProps): React.JSX.Element {
  const { t } = useTranslation();
  const labelId = React.useId();
  const isPassword = inputProps.secureTextEntry === true;
  const [reveal, setReveal] = React.useState(false);

  return (
    <View className="gap-2">
      <Text nativeID={labelId} variant="label" className={labelClassName}>
        {label}
      </Text>
      <View className="justify-center">
        <Input
          error={error != null}
          // Read out with the field: what it is, and what is wrong with it.
          accessibilityLabel={[label, error].filter((part) => part != null).join(', ')}
          // Android reads the placeholder of an empty field in place of its label.
          accessibilityLabelledBy={labelId}
          accessibilityHint={helper}
          {...inputProps}
          secureTextEntry={isPassword && !reveal}
          className={cn(isPassword && 'pr-12', className)}
        />
        {isPassword ? (
          <Pressable
            onPress={() => setReveal((v) => !v)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t(reveal ? 'common.hidePassword' : 'common.showPassword')}
            className="absolute right-3"
          >
            {reveal ? (
              <EyeSlash size={22} color={hsl('mutedForeground')} />
            ) : (
              <Eye size={22} color={hsl('mutedForeground')} />
            )}
          </Pressable>
        ) : null}
      </View>
      {error != null ? (
        <Text accessibilityLiveRegion="polite" className="mt-0.5 text-[13px] text-destructive">
          {error}
        </Text>
      ) : helper != null ? (
        <Text className="mt-0.5 text-[13px] text-muted-foreground">{helper}</Text>
      ) : null}
    </View>
  );
}
