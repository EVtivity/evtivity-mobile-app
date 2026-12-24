// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { usePrivateScreen } from '@/lib/use-private-screen';
import { useTranslation } from 'react-i18next';
import { Button, ScreenBackground, useToast } from '@/components/ui';
import { AuthHeader } from '@/components/AuthHeader';
import { useAuth } from '@/lib/auth';
import { APP_NAME } from '@/lib/config';

// Full-screen gate shown when biometric lock is on and the app resumes with a
// live session. Prompts Face ID / Touch ID / fingerprint, falling back to the
// device passcode; on success unlocks.
export function BiometricLock(): React.JSX.Element {
  const { t } = useTranslation();
  const unlock = useAuth((s) => s.unlock);
  const setBiometricEnabled = useAuth((s) => s.setBiometricEnabled);
  const toast = useToast();
  const logout = useAuth((s) => s.logout);

  // Hide session content from the app switcher snapshot while locked.
  usePrivateScreen();

  const prompt = React.useCallback(async () => {
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    if (level === LocalAuthentication.SecurityLevel.NONE) {
      // The driver removed the screen lock of the phone: there is nothing to
      // authenticate against, so the app opens, turns its lock off and says so
      // instead of pretending to be locked.
      // The choice may not be written: the app opens all the same.
      await setBiometricEnabled(false).catch(() => undefined);
      unlock();
      toast.show(t('account.biometricTurnedOff'), 'error');
      return;
    }
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: t('auth.unlockPrompt', { app: APP_NAME }),
      // Allow the device passcode when biometrics fail, but never silently skip
      // the prompt.
      disableDeviceFallback: false,
    });
    if (result.success) unlock();
  }, [t, toast, unlock, setBiometricEnabled]);

  React.useEffect(() => {
    void prompt();
  }, [prompt]);

  return (
    <ScreenBackground>
      <View className="flex-1 justify-center px-8">
        <AuthHeader subtitle={t('auth.unlockSubtitle')} />
        <View className="w-full gap-3">
          <Button title={t('auth.unlock')} onPress={() => void prompt()} />
          <Button title={t('auth.signOut')} variant="ghost" onPress={() => void logout()} />
        </View>
      </View>
    </ScreenBackground>
  );
}
