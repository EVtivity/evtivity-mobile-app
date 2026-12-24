// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { useQuery, type UseQueryOptions, type UseQueryResult } from '@tanstack/react-query';
import { NavigationContext } from 'expo-router/react-navigation';

/**
 * Whether the screen this runs in is the one the driver sees. Tabs and stacks
 * keep the screens behind it mounted. True outside a navigator.
 */
export function useScreenFocused(): boolean {
  const navigation = React.useContext(NavigationContext);
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      const offFocus = navigation?.addListener('focus', onChange);
      const offBlur = navigation?.addListener('blur', onChange);
      return () => {
        offFocus?.();
        offBlur?.();
      };
    },
    [navigation],
  );
  return React.useSyncExternalStore(subscribe, () => navigation?.isFocused() ?? true);
}

/**
 * useQuery for data that is asked for again and again (refetchInterval). A
 * screen in the background stops asking and keeps its last values. Back in
 * front it reads again at once when they are older than their staleTime.
 */
export function useScreenQuery<T>(
  options: Omit<UseQueryOptions<T>, 'enabled'> & { enabled?: boolean },
): UseQueryResult<T> {
  const focused = useScreenFocused();
  return useQuery({ ...options, enabled: focused && options.enabled !== false });
}
