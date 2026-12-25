// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { Text } from './Text';
import { cn } from '@/lib/cn';
import { hasSession, sessionEpoch } from '@/lib/session';
import { shadow } from '@/lib/shadow';

type ToastTone = 'default' | 'success' | 'error';

interface ToastMessage {
  id: number;
  text: string;
  tone: ToastTone;
}

interface Toasts {
  messages: ToastMessage[];
  /** The open sheets, the one on top last. */
  sheets: string[];
}

const useToasts = create<Toasts>(() => ({ messages: [], sheets: [] }));
const timers = new Map<number, ReturnType<typeof setTimeout>>();
let lastId = 0;

/** How long a message shows. */
export const TOAST_MS = 3000;

function drop(id: number): void {
  clearTimeout(timers.get(id));
  timers.delete(id);
  useToasts.setState((s) => ({ messages: s.messages.filter((m) => m.id !== id) }));
}

function show(text: string, tone: ToastTone = 'default'): void {
  const { sheets, messages } = useToasts.getState();
  const id = ++lastId;
  // An error in a sheet stays beside its fields until the driver tries again or closes it.
  const stays = tone === 'error' && sheets.length > 0;
  if (sheets.length > 0) messages.forEach((m) => drop(m.id));
  useToasts.setState((s) => ({ messages: [...s.messages, { id, text, tone }] }));
  if (!stays) timers.set(id, setTimeout(drop, TOAST_MS, id));
}

const TONE: Record<ToastTone, string> = {
  default: 'bg-foreground',
  success: 'bg-success',
  error: 'bg-destructive',
};

/** The messages of the app, at the top of the screen while no sheet covers it. */
export function ToastProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const messages = useToasts((s) => s.messages);
  const covered = useToasts((s) => s.sheets.length > 0);
  React.useEffect(
    () => () => {
      useToasts.getState().messages.forEach((m) => drop(m.id));
    },
    [],
  );
  return (
    <>
      {children}
      <SafeAreaView
        edges={['top']}
        pointerEvents="none"
        className="absolute inset-x-0 top-0 items-center"
      >
        <View className="w-full gap-2 px-4 pt-2">
          {covered
            ? null
            : messages.map((m) => (
                <Animated.View
                  key={m.id}
                  entering={FadeInUp.springify().damping(18)}
                  exiting={FadeOutUp.duration(200)}
                  style={shadow.lg}
                  className={cn('rounded-2xl px-4 py-3.5', TONE[m.tone])}
                >
                  <Text weight="semibold" className="text-sm text-background">
                    {m.text}
                  </Text>
                </Animated.View>
              ))}
        </View>
      </SafeAreaView>
    </>
  );
}

/** The messages inside the sheet on top, which lies above the screen and its messages. */
export function SheetToasts(): React.JSX.Element | null {
  const id = React.useId();
  const messages = useToasts((s) => s.messages);
  const onTop = useToasts((s) => s.sheets[s.sheets.length - 1] === id);
  React.useEffect(() => {
    useToasts.setState((s) => ({ sheets: [...s.sheets, id] }));
    return () => {
      const rest = useToasts.getState().sheets.filter((sheet) => sheet !== id);
      useToasts.setState({ sheets: rest });
      // An error belongs to its sheet; what a closing sheet says goes on at the top.
      if (rest.length === 0) {
        useToasts
          .getState()
          .messages.filter((m) => m.tone === 'error' && !timers.has(m.id))
          .forEach((m) => drop(m.id));
      }
    };
  }, [id]);
  if (!onTop || messages.length === 0) return null;
  return (
    <View testID="sheet-messages" accessibilityLiveRegion="assertive" className="gap-2 px-4 pt-3">
      {messages.map((m) => (
        <View key={m.id} className={cn('rounded-xl px-4 py-3', TONE[m.tone])}>
          <Text weight="semibold" className="text-sm text-background">
            {m.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

/**
 * Shows short messages. A screen of a session that has ended says nothing any
 * more: whatever it still waited for (a stop, a lookup) ends with the sign-out.
 */
export function useToast(): { show: typeof show } {
  const [session] = React.useState(() => (hasSession() ? sessionEpoch() : null));
  return React.useMemo(
    () => ({
      show: (text: string, tone?: ToastTone): void => {
        if (session != null && session !== sessionEpoch()) return;
        show(text, tone);
      },
    }),
    [session],
  );
}
