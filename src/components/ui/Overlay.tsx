// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { cn } from '@/lib/cn';
import { KeyboardAvoider } from './KeyboardAvoider';

const useOpenOverlays = create<{ count: number }>(() => ({ count: 0 }));

/** Whether a sheet or dialog covers the screens. */
export function useOverlayOpen(): boolean {
  return useOpenOverlays((s) => s.count > 0);
}

/**
 * The one frame of everything that opens over a screen (Sheet, ConfirmDialog):
 * the dim backdrop, room for the keyboard, and closing. The Android back
 * button closes the overlay on top and leaves the page behind it alone.
 */
export function Overlay({
  onClose,
  align,
  className,
  children,
}: {
  onClose: () => void;
  align: 'bottom' | 'center';
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const { t } = useTranslation();
  const close = React.useRef(onClose);
  React.useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  // The handler registered last answers first: the overlay opened last closes first.
  React.useEffect(() => {
    useOpenOverlays.setState((s) => ({ count: s.count + 1 }));
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current();
      return true;
    });
    return () => {
      back.remove();
      useOpenOverlays.setState((s) => ({ count: s.count - 1 }));
    };
  }, []);

  return (
    <KeyboardAvoider>
      <View
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        className={cn(
          'flex-1',
          align === 'bottom' ? 'justify-end' : 'items-center justify-center',
          className,
        )}
      >
        {/* Beside the content, not around it: a screen reader reads a pressable
            and everything in it as one button. */}
        <Pressable
          testID="overlay-backdrop"
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          onPress={onClose}
          className="absolute inset-0 bg-black/60"
        />
        {children}
      </View>
    </KeyboardAvoider>
  );
}
