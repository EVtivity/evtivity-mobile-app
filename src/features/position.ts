// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { AppState, Linking } from 'react-native';
import * as Location from 'expo-location';

export interface Position {
  /** off: refused, or switched off for the phone. not_found: no fix. */
  state: 'finding' | 'found' | 'off' | 'not_found';
  coords: { lat: number; lng: number } | null;
  /** Asks again, or opens the settings of the phone when the system asks no more. */
  turnOn: () => void;
}

// A weak signal gives no fix at all, and the system waits for one without end.
export const POSITION_TIMEOUT_MS = 15_000;

type Found = Omit<Position, 'turnOn'> & { canAskAgain: boolean };

async function locate(ask: boolean): Promise<Found> {
  const permission = ask
    ? await Location.requestForegroundPermissionsAsync()
    : await Location.getForegroundPermissionsAsync();
  const { canAskAgain } = permission;
  if (permission.status !== 'granted') return { state: 'off', coords: null, canAskAgain };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Balanced accuracy: a 50 km "nearby" search does not need a GPS fix, and
    // Balanced returns faster with less battery.
    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('no position')), POSITION_TIMEOUT_MS);
      }),
    ]);
    const coords = { lat: fix.coords.latitude, lng: fix.coords.longitude };
    return { state: 'found', coords, canAskAgain };
  } catch {
    const on = await Location.hasServicesEnabledAsync().catch(() => true);
    return { state: on ? 'not_found' : 'off', coords: null, canAskAgain };
  } finally {
    clearTimeout(timer);
  }
}

const FINDING: Found = { state: 'finding', coords: null, canAskAgain: true };

/** The position of the phone for the chargers nearby. Asks for it once per screen. */
export function usePosition(): Position {
  const [found, setFound] = React.useState<Found>(FINDING);
  const { state, coords, canAskAgain } = found;
  const mounted = React.useRef(true);

  const find = React.useCallback((ask: boolean): void => {
    void locate(ask)
      .catch((): Found => ({ ...FINDING, state: 'not_found' }))
      .then((next) => {
        if (mounted.current) setFound(next);
      });
  }, []);

  React.useEffect(() => {
    mounted.current = true;
    find(true);
    return () => {
      mounted.current = false;
    };
  }, [find]);

  // Back from the settings of the phone, where the driver may have switched it on.
  React.useEffect(() => {
    if (state !== 'off') return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') find(false);
    });
    return () => sub.remove();
  }, [state, find]);

  const turnOn = React.useCallback(() => {
    if (state === 'off' && !canAskAgain) {
      void Linking.openSettings();
      return;
    }
    setFound(FINDING);
    find(true);
  }, [state, canAskAgain, find]);

  return { state, coords, turnOn };
}
