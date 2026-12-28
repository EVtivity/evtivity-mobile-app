// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { sessionEpoch } from './session';

/** Drafts of the signed-in driver by key. In memory only: a sign-out or the end of the app drops them. */
const drafts = new Map<string, unknown>();
let draftsOf = sessionEpoch();

function draftsNow(): Map<string, unknown> {
  if (draftsOf !== sessionEpoch()) {
    drafts.clear();
    draftsOf = sessionEpoch();
  }
  return drafts;
}

/**
 * Text the driver writes and has not sent, kept when its screen goes away: the
 * biometric lock replaces every screen as soon as the app leaves the
 * foreground, and the tab bar closes an open support case. Set it to `empty`
 * once it is sent. `empty` is the same value on every render.
 */
export function useDraft<T>(key: string, empty: T): [T, (next: T | ((current: T) => T)) => void] {
  const read = (): T => (draftsNow().has(key) ? (draftsNow().get(key) as T) : empty);
  const [value, setValue] = React.useState<T>(read);
  return [
    value,
    (next) => {
      const draft = typeof next === 'function' ? (next as (current: T) => T)(read()) : next;
      if (draft === empty) draftsNow().delete(key);
      else draftsNow().set(key, draft);
      setValue(draft);
    },
  ];
}
