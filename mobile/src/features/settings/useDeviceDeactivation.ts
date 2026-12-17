// Deactivate this device (plan Decisions "Deactivation (Q22/Q25)"): confirm with the warning,
// re-authenticate, then wipe locally. The backend is not told; the device stays registered until a
// platform admin revokes it. After the wipe the root gate shows onboarding.
import { useState } from 'react';
import { Alert } from 'react-native';

import { logger } from '../../logging/logger';
import { wipeDevice } from '../../session/deviceSession';
import { requestReauthentication } from '../../session/reauth';

export const DEACTIVATION_CONFIRM_TITLE = 'Deactivate this device?';
export const DEACTIVATION_WARNING =
  'This removes the roster and today’s history from this phone. The device stays registered until a platform admin revokes it.';
export const DEACTIVATION_CONFIRM_BUTTON_LABEL = 'Deactivate';
export const DEACTIVATION_REAUTHENTICATION_REASON = 'Deactivate this device';
export const DEACTIVATION_NOT_CONFIRMED_MESSAGE =
  'Face ID or passcode didn’t confirm it’s you. This device is still active.';

export interface DeviceDeactivation {
  /** Shows the confirmation dialog; the rest of the flow runs from its Deactivate button. */
  requestDeviceDeactivation(): void;
  isDeactivating: boolean;
  deactivationErrorMessage?: string;
}

export function useDeviceDeactivation(): DeviceDeactivation {
  const [isDeactivating, setIsDeactivating] = useState(false);
  const [deactivationErrorMessage, setDeactivationErrorMessage] = useState<string | undefined>(
    undefined,
  );

  const deactivateAfterReauthentication = async () => {
    setIsDeactivating(true);
    setDeactivationErrorMessage(undefined);
    const isAuthenticated = await requestReauthentication(DEACTIVATION_REAUTHENTICATION_REASON);
    if (!isAuthenticated) {
      setIsDeactivating(false);
      setDeactivationErrorMessage(DEACTIVATION_NOT_CONFIRMED_MESSAGE);
      return;
    }
    try {
      await wipeDevice('deactivated');
      logger.info('settings.device_deactivated');
    } catch (wipeError) {
      // The session is signed out in memory regardless and the gate leaves this screen; the next
      // launch finishes the wipe.
      logger.error('settings.device_deactivation_wipe_failed', { error: wipeError });
    }
  };

  const requestDeviceDeactivation = () => {
    Alert.alert(DEACTIVATION_CONFIRM_TITLE, DEACTIVATION_WARNING, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: DEACTIVATION_CONFIRM_BUTTON_LABEL,
        style: 'destructive',
        onPress: () => void deactivateAfterReauthentication(),
      },
    ]);
  };

  return { requestDeviceDeactivation, isDeactivating, deactivationErrorMessage };
}
