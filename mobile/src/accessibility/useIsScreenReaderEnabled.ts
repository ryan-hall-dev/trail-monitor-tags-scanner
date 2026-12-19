import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { logger } from '../logging/logger';

/** True while VoiceOver/TalkBack is on; follows live changes. Defaults to false until known. */
export function useIsScreenReaderEnabled(): boolean {
  const [isScreenReaderEnabled, setIsScreenReaderEnabled] = useState(false);
  useEffect(() => {
    let isCurrent = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((isEnabled) => {
        if (isCurrent) setIsScreenReaderEnabled(isEnabled);
      })
      .catch((screenReaderQueryError: unknown) => {
        // Unknown: keep the sighted default (countdown runs); the change event still applies later.
        logger.warn('accessibility.screen_reader_query_failed', { error: screenReaderQueryError });
      });
    const screenReaderSubscription = AccessibilityInfo.addEventListener(
      'screenReaderChanged',
      setIsScreenReaderEnabled,
    );
    return () => {
      isCurrent = false;
      screenReaderSubscription.remove();
    };
  }, []);
  return isScreenReaderEnabled;
}
