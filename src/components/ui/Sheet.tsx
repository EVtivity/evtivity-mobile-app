// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { X } from '@/components/icons';
import { Text } from './Text';
import { CardSurface } from './surface';
import { Portal } from './Portal';
import { Overlay } from './Overlay';
import { SheetToasts } from './Toast';
import { hsl, useSurfaceTextVars } from '@/lib/theme';
import { useScreenFocused } from '@/lib/use-screen-query';

// Bottom sheet rendered through the root Portal (not react-native Modal, which
// renders blank / freezes on the New Architecture on this RN version). Backdrop
// tap, the X and the Android back button close it. It belongs to its screen:
// behind another one (a link, a push notification) it does not show. What its
// actions say (useToast) shows inside it, above the fields.
export function Sheet({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const { t } = useTranslation();
  const surfaceVars = useSurfaceTextVars();
  const focused = useScreenFocused();
  if (!visible || !focused) return null;
  return (
    <Portal>
      <Overlay align="bottom" onClose={onClose}>
        <View style={surfaceVars} className="max-h-[85%] rounded-t-2xl bg-card">
          <SafeAreaView edges={['bottom']} className="shrink">
            <CardSurface>
              <View className="flex-row items-center justify-between gap-3 border-b border-border px-4 py-4">
                <Text variant="h3" accessibilityRole="header" className="flex-1">
                  {title ?? ''}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('common.close')}
                  onPress={onClose}
                  hitSlop={12}
                >
                  <X size={22} color={hsl('mutedForeground')} />
                </Pressable>
              </View>
              <SheetToasts />
              <ScrollView
                className="shrink"
                contentContainerClassName="gap-4 p-4"
                keyboardShouldPersistTaps="handled"
              >
                {children}
              </ScrollView>
            </CardSurface>
          </SafeAreaView>
        </View>
      </Overlay>
    </Portal>
  );
}
