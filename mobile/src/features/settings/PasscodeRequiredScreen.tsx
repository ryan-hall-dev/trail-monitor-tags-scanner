// Blocking "Set a device passcode" screen (plan Decisions "Lock (Q9)"). Without a passcode nothing
// protects the Keychain items or the unlock, so the app stays here until one is set. The app
// lifecycle re-checks on every return from the background; the second button re-checks on demand.
import { useState } from 'react';
import { Linking } from 'react-native';

import { Button } from '../../components/Button';
import { logger } from '../../logging/logger';
import { refreshDevicePasscodeStatus } from '../../session/reauth';
import { CentredMessageScreen } from './CentredMessageScreen';

export const PASSCODE_STILL_NOT_SET_MESSAGE =
  'No passcode found yet. Set one in the Settings app under Face ID & Passcode, then try again.';
export const PASSCODE_CHECK_FAILED_MESSAGE = 'Couldn’t check for a passcode. Try again.';
export const OPEN_SETTINGS_FAILED_MESSAGE =
  'Couldn’t open Settings. Open the Settings app and set a passcode there.';

export function PasscodeRequiredScreen() {
  const [statusMessage, setStatusMessage] = useState<string | undefined>(undefined);
  const [isCheckingPasscode, setIsCheckingPasscode] = useState(false);

  const openDeviceSettings = async () => {
    try {
      await Linking.openSettings();
    } catch (openSettingsError) {
      logger.warn('passcode_required.open_settings_failed', { error: openSettingsError });
      setStatusMessage(OPEN_SETTINGS_FAILED_MESSAGE);
    }
  };

  const recheckDevicePasscode = async () => {
    setIsCheckingPasscode(true);
    setStatusMessage(undefined);
    try {
      // When a passcode is now set, the root gate moves on and this screen unmounts.
      const isPasscodeSet = await refreshDevicePasscodeStatus();
      if (!isPasscodeSet) setStatusMessage(PASSCODE_STILL_NOT_SET_MESSAGE);
    } catch (passcodeCheckError) {
      logger.error('passcode_required.passcode_check_failed', { error: passcodeCheckError });
      setStatusMessage(PASSCODE_CHECK_FAILED_MESSAGE);
    } finally {
      setIsCheckingPasscode(false);
    }
  };

  return (
    <CentredMessageScreen
      testID="passcode-required-screen"
      iconName="key-outline"
      tone="accent"
      title="Set a device passcode"
      bodyParagraphs={[
        'Trail Monitor Tags needs a device passcode to protect rider emergency details.',
        'Set a passcode in the Settings app, then come back here.',
      ]}
      statusMessage={statusMessage}
      actions={
        <>
          <Button label="Open Settings" onPress={() => void openDeviceSettings()} />
          <Button
            label="I’ve set a passcode"
            variant="secondary"
            isLoading={isCheckingPasscode}
            onPress={() => void recheckDevicePasscode()}
          />
        </>
      }
    />
  );
}
