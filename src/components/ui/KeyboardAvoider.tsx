// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { KeyboardAvoidingView } from 'react-native';

/**
 * Keeps what the driver types in above the keyboard, on iOS and Android alike:
 * Android draws the app behind the keyboard too (edge to edge) and no longer
 * makes the window smaller.
 */
export function KeyboardAvoider({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      {children}
    </KeyboardAvoidingView>
  );
}
