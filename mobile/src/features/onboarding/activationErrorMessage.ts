// Plain-language messages for a failed activation (plan Decisions "Error mapping"). They never
// quote the error itself: messages can hold URLs, HTTP details or server text.
import {
  ActivationCodeExpiredError,
  ActivationCodeRejectedError,
  ApiError,
  NetworkError,
  type NetworkFailureKind,
} from '../../api/errors';

export const ACTIVATION_CODE_REJECTED_MESSAGE =
  'That code wasn’t recognised. Check it and try again.';
export const ACTIVATION_CODE_EXPIRED_MESSAGE =
  'That code has expired. Ask your platform admin for a new one.';
export const SERVER_UNREACHABLE_MESSAGE =
  'Couldn’t reach the server. Check your connection and try again.';
// A timeout or dropped connection may have lost the response after the backend spent the
// single-use code, so a retry with the same code can never succeed. We cannot know, so only hint.
export const SERVER_UNREACHABLE_CODE_MAY_BE_USED_MESSAGE = `${SERVER_UNREACHABLE_MESSAGE} If this keeps failing, ask for a new code.`;
export const DEVICE_SETUP_FAILED_MESSAGE = 'Couldn’t finish setting up this device. Try again.';

const FAILURE_KINDS_THAT_MAY_HAVE_LOST_THE_RESPONSE: ReadonlySet<NetworkFailureKind> = new Set([
  'timeout',
  'connection_failed',
]);

/**
 * Rejected and expired codes get their own message; every other API failure (network, timeout,
 * server error, unexpected response) reads as "couldn’t reach the server", plus a hint to ask for a
 * new code when the response may have been lost. Anything else failed on the device itself (e.g.
 * the encrypted database), so the user is told to try again.
 */
export function describeActivationError(activationError: unknown): string {
  if (activationError instanceof ActivationCodeRejectedError)
    return ACTIVATION_CODE_REJECTED_MESSAGE;
  if (activationError instanceof ActivationCodeExpiredError) return ACTIVATION_CODE_EXPIRED_MESSAGE;
  if (
    activationError instanceof NetworkError &&
    FAILURE_KINDS_THAT_MAY_HAVE_LOST_THE_RESPONSE.has(activationError.failureKind)
  ) {
    return SERVER_UNREACHABLE_CODE_MAY_BE_USED_MESSAGE;
  }
  if (activationError instanceof ApiError) return SERVER_UNREACHABLE_MESSAGE;
  return DEVICE_SETUP_FAILED_MESSAGE;
}
