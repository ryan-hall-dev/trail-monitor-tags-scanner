// The onboarding's first authentication (plan Decisions "Lock"). It goes through unlockApp(), the
// only way to unlock; a device without a passcode never gets here (the root gate shows
// passcode-required first).
import { useRef, useState } from 'react';

import { logger } from '../../logging/logger';
import { unlockApp } from '../../session/appLock';

export const FIRST_UNLOCK_PROMPT_REASON = 'Unlock Trail Monitor Tags';

export interface FirstUnlock {
  isUnlocking: boolean;
  /** True after the last attempt failed or was cancelled; cleared by the next attempt. */
  didUnlockFail: boolean;
  /** Resolves true once unlocked. Ignored (false) while a prompt is already up. */
  runFirstUnlock(): Promise<boolean>;
}

export function useFirstUnlock(): FirstUnlock {
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [didUnlockFail, setDidUnlockFail] = useState(false);
  const isUnlockingRef = useRef(false);

  async function runFirstUnlock(): Promise<boolean> {
    if (isUnlockingRef.current) return false;
    isUnlockingRef.current = true;
    setIsUnlocking(true);
    setDidUnlockFail(false);
    try {
      const isUnlocked = await unlockApp(FIRST_UNLOCK_PROMPT_REASON);
      setDidUnlockFail(!isUnlocked);
      return isUnlocked;
    } catch (unlockError) {
      // Fail closed: e.g. the app lock is not started. Stay on this screen with a retry.
      logger.error('onboarding.first_unlock_error', { error: unlockError });
      setDidUnlockFail(true);
      return false;
    } finally {
      isUnlockingRef.current = false;
      setIsUnlocking(false);
    }
  }

  return { isUnlocking, didUnlockFail, runFirstUnlock };
}
