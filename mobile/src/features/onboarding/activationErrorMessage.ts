// Plain-language messages for a failed activation (plan Decisions "Error mapping"). They never
// quote the error itself: messages can hold URLs, HTTP details or server text.
import {
  ActivationCodeExpiredError,
  ActivationCodeRejectedError,
  ApiError,
} from '../../api/errors';

export const ACTIVATION_CODE_REJECTED_MESSAGE =
  "That code wasn't recognised. Check it and try again.";
export const ACTIVATION_CODE_EXPIRED_MESSAGE =
  'That code has expired. Ask your platform admin for a new one.';
export const SERVER_UNREACHABLE_MESSAGE =
  "Couldn't reach the server. Check your connection and try again.";
export const DEVICE_SETUP_FAILED_MESSAGE = "Couldn't finish setting up this device. Try again.";

/**
 * Rejected and expired codes get their own message; every other API failure (network, timeout,
 * server error, unexpected response) reads as "couldn't reach the server". Anything else failed on
 * the device itself (e.g. the encrypted database), so the user is told to try again.
 */
export function describeActivationError(activationError: unknown): string {
  if (activationError instanceof ActivationCodeRejectedError)
    return ACTIVATION_CODE_REJECTED_MESSAGE;
  if (activationError instanceof ActivationCodeExpiredError) return ACTIVATION_CODE_EXPIRED_MESSAGE;
  if (activationError instanceof ApiError) return SERVER_UNREACHABLE_MESSAGE;
  return DEVICE_SETUP_FAILED_MESSAGE;
}
