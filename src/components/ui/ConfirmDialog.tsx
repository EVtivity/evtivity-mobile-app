// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from './Text';
import { Button } from './Button';
import { CardSurface } from './surface';
import { Overlay } from './Overlay';
import { shadow } from '@/lib/shadow';
import { useSurfaceTextVars } from '@/lib/theme';

interface ConfirmOptions {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  // Red only for what ends or removes something; anything else is green.
  destructive?: boolean;
  // Something to read, with one button and nothing to decide.
  notice?: boolean;
}

type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = React.createContext<ConfirmFn>(() => Promise.resolve(false));

export function useConfirm(): ConfirmFn {
  return React.useContext(ConfirmContext);
}

interface PendingState {
  opts: ConfirmOptions;
  resolve: (value: boolean) => void;
}

// App-wide confirmation dialog. Any destructive action awaits `confirm({...})`
// and only proceeds when the user taps the confirm button. The backdrop and the
// Android back button answer no.
export function ConfirmProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { t } = useTranslation();
  const surfaceVars = useSurfaceTextVars();
  const [pending, setPending] = React.useState<PendingState | null>(null);

  const confirm = React.useCallback<ConfirmFn>(
    (opts) => new Promise<boolean>((resolve) => setPending({ opts, resolve })),
    [],
  );

  const settle = (value: boolean): void => {
    pending?.resolve(value);
    setPending(null);
  };

  const opts = pending?.opts;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {/* In-tree overlay instead of react-native Modal: Modal renders blank /
          freezes on the New Architecture (Fabric/Bridgeless) on this RN version.
          No elevation on it: an elevated full-screen view casts an ambient edge
          shadow. zIndex stacks it above the navigator without one. */}
      {pending != null ? (
        <View className="absolute inset-0 z-50">
          <Overlay align="center" className="px-8" onClose={() => settle(false)}>
            <View
              style={[shadow.xl, surfaceVars]}
              className="w-full max-w-sm rounded-2xl border border-white/20 bg-card p-5"
            >
              <CardSurface>
                <Text variant="h3" accessibilityRole="header" className="mb-1.5">
                  {opts?.title ?? ''}
                </Text>
                {opts?.message != null ? (
                  <Text variant="muted" className="mb-5 leading-relaxed">
                    {opts.message}
                  </Text>
                ) : (
                  <View className="mb-5" />
                )}
                <View className="flex-row gap-3">
                  {opts?.notice === true ? null : (
                    <View className="flex-1">
                      <Button
                        title={opts?.cancelText ?? t('common.cancel')}
                        variant="secondary"
                        onPress={() => settle(false)}
                      />
                    </View>
                  )}
                  <View className="flex-1">
                    <Button
                      title={opts?.confirmText ?? t('common.confirm')}
                      variant={opts?.destructive === true ? 'destructive' : 'primary'}
                      onPress={() => settle(true)}
                    />
                  </View>
                </View>
              </CardSurface>
            </View>
          </Overlay>
        </View>
      ) : null}
    </ConfirmContext.Provider>
  );
}
