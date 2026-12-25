// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Plain stand-ins for the ui barrel (which pulls in reanimated, without native
// worklets under jest), for screen tests: jest.mock('@/components/ui', () =>
// require('@/test-utils/ui-mock').uiMock). Each keeps the props a test reads
// (testID, title, value, checked, disabled) and its press handler.

import React from 'react';
import { Pressable, Text as RNText, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { apiErrorMessage } from '@/lib/api';

/** The toast of every screen under test: `toastShow(text, tone)`. */
export const toastShow = jest.fn();

/** The error toast of every screen under test. */
export const apiErrorShow = jest.fn();

/** The dialog of every screen under test: `confirmAsk({ title, ... })`, answered yes. */
export const confirmAsk = jest.fn(async (_options: object) => true);

function Box({ children, testID }: { children?: React.ReactNode; testID?: string }) {
  return <View testID={testID}>{children}</View>;
}

function Text({ children, testID }: { children?: React.ReactNode; testID?: string }) {
  return <RNText testID={testID}>{children}</RNText>;
}

function Button({
  title,
  testID,
  onPress,
  disabled,
  loading,
}: {
  title: string;
  testID?: string;
  onPress?: () => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  const off = disabled === true || loading === true;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={off ? undefined : onPress}
    >
      <RNText>{title}</RNText>
    </Pressable>
  );
}

function Field({
  testID,
  label,
  value,
  onChangeText,
  error,
}: {
  testID?: string;
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  error?: string;
}) {
  return (
    <View>
      <RNText>{label}</RNText>
      <TextInput testID={testID} value={value} onChangeText={onChangeText} />
      {error != null ? <RNText>{error}</RNText> : null}
    </View>
  );
}

function Checkbox({
  testID,
  label,
  checked,
  onChange,
  children,
}: {
  testID?: string;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  children?: React.ReactNode;
}) {
  return (
    <View>
      <Pressable
        testID={testID}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        onPress={() => onChange(!checked)}
      >
        <RNText>{label}</RNText>
      </Pressable>
      {children}
    </View>
  );
}

function Sheet({
  visible,
  title,
  children,
}: {
  visible: boolean;
  title?: string;
  children?: React.ReactNode;
}) {
  if (!visible) return null;
  return (
    <View testID="sheet">
      <RNText>{title}</RNText>
      {children}
    </View>
  );
}

function Segmented({
  segments,
  onChange,
}: {
  segments: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <View>
      {segments.map((s) => (
        <Pressable key={s.value} testID={`segment-${s.value}`} onPress={() => onChange(s.value)}>
          <RNText>{s.label}</RNText>
        </Pressable>
      ))}
    </View>
  );
}

function EmptyState({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <View>
      <RNText>{title}</RNText>
      {action}
    </View>
  );
}

function LoadError({
  error,
  onRetry,
  testID = 'load-error-retry',
  notFound,
}: {
  error: unknown;
  onRetry: () => void;
  testID?: string;
  notFound?: React.ReactElement;
}) {
  const { t } = useTranslation();
  if (notFound != null && (error as { status?: number } | null)?.status === 404) return notFound;
  return (
    <EmptyState
      title={apiErrorMessage(error, t)}
      action={<Button testID={testID} title={t('common.retry')} onPress={onRetry} />}
    />
  );
}

function OptionRow({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
    >
      <RNText>{label}</RNText>
    </Pressable>
  );
}

export const uiMock = {
  Text,
  Screen: Box,
  Card: Box,
  Button,
  Field,
  Checkbox,
  Sheet,
  Segmented,
  EmptyState,
  LoadError,
  OptionRow,
  FormSuccess: ({ message, testID }: { message: string; testID?: string }) => (
    <RNText testID={testID}>{message}</RNText>
  ),
  oneWordFits: () => ({}),
  KeyboardAvoider: Box,
  BackButton: () => null,
  Spinner: () => <View testID="spinner" />,
  Badge: ({ label }: { label: string }) => <RNText>{label}</RNText>,
  useToast: () => ({ show: toastShow }),
  useConfirm: () => confirmAsk,
  AddButton: Button,
  useApiErrorToast: () => apiErrorShow,
};
