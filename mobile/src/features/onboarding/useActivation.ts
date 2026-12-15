// The activation code field and its submit (plan task 4b.1, Decisions "Activation"). The code is
// normalised as typed (trimmed, uppercased) so a pasted code with stray spaces just works. A failed
// activation keeps the code in the field so the user can fix one character; activateDevice()
// writes nothing before the API accepts the code, so there is never anything to wipe.
import { useRef, useState } from 'react';

import type { ApiClient } from '../../api/ApiClient';
import { getSharedApiClient } from '../../api/createApiClient';
import { logger } from '../../logging/logger';
import { activateDevice, normalizeActivationCode } from '../../session/deviceSession';
import { describeActivationError, SERVER_UNREACHABLE_MESSAGE } from './activationErrorMessage';

export interface Activation {
  activationCode: string;
  updateActivationCode(typedActivationCode: string): void;
  isSubmitting: boolean;
  /** False while the code is empty or a submit is running. */
  canSubmit: boolean;
  errorMessage: string | undefined;
  /** Resolves true once the device is activated. Ignored (false) while one is already running. */
  submitActivation(): Promise<boolean>;
}

export function useActivation(): Activation {
  const [activationCode, setActivationCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);
  // State updates are async; the ref blocks a second tap that lands before the re-render.
  const isSubmittingRef = useRef(false);

  function updateActivationCode(typedActivationCode: string): void {
    setActivationCode(normalizeActivationCode(typedActivationCode));
    setErrorMessage(undefined);
  }

  async function submitActivation(): Promise<boolean> {
    if (isSubmittingRef.current || activationCode === '') return false;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(undefined);
    try {
      let apiClient: ApiClient;
      try {
        // Resolved here, not at startup: a build without an API base URL shows a message instead
        // of crashing.
        apiClient = getSharedApiClient();
      } catch (configurationError) {
        logger.error('onboarding.api_client_unavailable', { error: configurationError });
        setErrorMessage(SERVER_UNREACHABLE_MESSAGE);
        return false;
      }
      await activateDevice(activationCode, apiClient);
      return true;
    } catch (activationError) {
      logger.warn('onboarding.activation_failed', { error: activationError });
      setErrorMessage(describeActivationError(activationError));
      return false;
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return {
    activationCode,
    updateActivationCode,
    isSubmitting,
    canSubmit: activationCode !== '' && !isSubmitting,
    errorMessage,
    submitActivation,
  };
}
