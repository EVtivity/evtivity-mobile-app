// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import * as ScreenCapture from 'expo-screen-capture';
import { useScreenFocused } from '@/lib/use-screen-query';

/**
 * Keeps a screen with secrets out of screenshots and the app switcher, only
 * while the driver sees it. Behind another tab it stays mounted, and would
 * else black out the whole app.
 */
export function usePrivateScreen(): void {
  const key = React.useId();
  const focused = useScreenFocused();
  React.useEffect(() => {
    if (!focused) return;
    void ScreenCapture.preventScreenCaptureAsync(key).catch(() => undefined);
    return () => {
      void ScreenCapture.allowScreenCaptureAsync(key).catch(() => undefined);
    };
  }, [key, focused]);
}
