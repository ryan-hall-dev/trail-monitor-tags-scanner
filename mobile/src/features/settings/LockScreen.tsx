// Lock screen (plan Decisions "Lock (Q9)"). Prompts for Face ID / passcode once by itself when it
// appears (as soon as the app is in the foreground), then only when the user taps Unlock, so a
// cancelled prompt never loops. Unlocking goes ONLY through unlockApp(), which authenticates first.
// No personal data: this screen shows before the user has proved who they are.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { Button } from '../../components/Button';
import { logger } from '../../logging/logger';
import { unlockApp } from '../../session/appLock';
import { CentredMessageScreen } from './CentredMessageScreen';

export const UNLOCK_PROMPT_REASON = 'Unlock Trail Monitor Tags';
export const LOCK_SCREEN_TITLE = 'Trail Monitor Tags is locked';
export const UNLOCK_FAILED_MESSAGE = 'Couldn’t unlock. Tap Unlock to try again.';

type UnlockStatus = 'idle' | 'prompting' | 'failed';

export function LockScreen() {
  const [unlockStatus, setUnlockStatus] = useState<UnlockStatus>('idle');
  const hasAutoPromptedRef = useRef(false);

  const attemptUnlock = useCallback(async () => {
    setUnlockStatus('prompting');
    let isUnlocked = false;
    try {
      isUnlocked = await unlockApp(UNLOCK_PROMPT_REASON);
    } catch (unlockError) {
      // Fail closed: stay locked and offer a retry.
      logger.error('lock.unlock_error', { error: unlockError });
    }
    // On success the root gate replaces this screen; until then nothing to show.
    setUnlockStatus(isUnlocked ? 'idle' : 'failed');
  }, []);

  // One automatic prompt per lock screen. If the lock happened while the app was in the background
  // (or inactive), wait for the return to 'active': a prompt cannot show in the background. A state
  // not reported yet (null/'unknown' at launch) counts as foreground, as in the lock controller.
  useEffect(() => {
    const autoPromptOnce = () => {
      if (hasAutoPromptedRef.current) return;
      hasAutoPromptedRef.current = true;
      void attemptUnlock();
    };
    const isAppInForeground =
      AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    if (isAppInForeground) {
      autoPromptOnce();
      return undefined;
    }
    const appStateSubscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') autoPromptOnce();
    });
    return () => appStateSubscription.remove();
  }, [attemptUnlock]);

  return (
    <CentredMessageScreen
      testID="lock-screen"
      iconName="lock-closed-outline"
      tone="accent"
      title={LOCK_SCREEN_TITLE}
      bodyParagraphs={['Use Face ID or your device passcode to continue.']}
      statusMessage={unlockStatus === 'failed' ? UNLOCK_FAILED_MESSAGE : undefined}
      actions={
        <Button
          label="Unlock"
          leadingIconName="lock-closed"
          isLoading={unlockStatus === 'prompting'}
          onPress={() => void attemptUnlock()}
        />
      }
    />
  );
}
