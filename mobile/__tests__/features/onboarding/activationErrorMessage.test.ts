import {
  ActivationCodeExpiredError,
  ActivationCodeRejectedError,
  ContractError,
  NetworkError,
  RequestCancelledError,
} from '../../../src/api/errors';
import {
  ACTIVATION_CODE_EXPIRED_MESSAGE,
  ACTIVATION_CODE_REJECTED_MESSAGE,
  describeActivationError,
  DEVICE_SETUP_FAILED_MESSAGE,
  SERVER_UNREACHABLE_CODE_MAY_BE_USED_MESSAGE,
  SERVER_UNREACHABLE_MESSAGE,
} from '../../../src/features/onboarding/activationErrorMessage';

describe('describeActivationError', () => {
  it('uses the agreed plain-language copy', () => {
    expect(ACTIVATION_CODE_REJECTED_MESSAGE).toBe(
      'That code wasn’t recognised. Check it and try again.',
    );
    expect(ACTIVATION_CODE_EXPIRED_MESSAGE).toBe(
      'That code has expired. Ask your platform admin for a new one.',
    );
    expect(SERVER_UNREACHABLE_MESSAGE).toBe(
      'Couldn’t reach the server. Check your connection and try again.',
    );
    expect(SERVER_UNREACHABLE_CODE_MAY_BE_USED_MESSAGE).toBe(
      'Couldn’t reach the server. Check your connection and try again. If this keeps failing, ask for a new code.',
    );
    expect(DEVICE_SETUP_FAILED_MESSAGE).toBe('Couldn’t finish setting up this device. Try again.');
  });

  it('uses curly apostrophes in every message', () => {
    for (const message of [
      ACTIVATION_CODE_REJECTED_MESSAGE,
      ACTIVATION_CODE_EXPIRED_MESSAGE,
      SERVER_UNREACHABLE_MESSAGE,
      SERVER_UNREACHABLE_CODE_MAY_BE_USED_MESSAGE,
      DEVICE_SETUP_FAILED_MESSAGE,
    ]) {
      expect(message).not.toContain("'");
    }
  });

  it.each([
    ['a rejected code', new ActivationCodeRejectedError(422), ACTIVATION_CODE_REJECTED_MESSAGE],
    ['an expired code', new ActivationCodeExpiredError(410), ACTIVATION_CODE_EXPIRED_MESSAGE],
    // The response may be lost after the code was spent: hint at a new code.
    [
      'a timeout',
      new NetworkError('activate', 'timeout'),
      SERVER_UNREACHABLE_CODE_MAY_BE_USED_MESSAGE,
    ],
    [
      'a failed connection',
      new NetworkError('activate', 'connection_failed'),
      SERVER_UNREACHABLE_CODE_MAY_BE_USED_MESSAGE,
    ],
    [
      'a rate limit',
      new NetworkError('activate', 'rate_limited', { httpStatus: 429 }),
      SERVER_UNREACHABLE_MESSAGE,
    ],
    // Regression (live check): a non-JSON activate 404 (dead tunnel, missing route).
    [
      'an unexpected status',
      new ContractError('activate', 'unexpected_status', { httpStatus: 404 }),
      SERVER_UNREACHABLE_MESSAGE,
    ],
    [
      'a server error',
      new NetworkError('activate', 'server_error', { httpStatus: 503 }),
      SERVER_UNREACHABLE_MESSAGE,
    ],
    [
      'a contract mismatch',
      new ContractError('activate', 'schema_mismatch'),
      SERVER_UNREACHABLE_MESSAGE,
    ],
    ['a cancelled request', new RequestCancelledError('activate'), SERVER_UNREACHABLE_MESSAGE],
    ['a device storage failure', new Error('database open failed'), DEVICE_SETUP_FAILED_MESSAGE],
    ['a non-error value', 'boom', DEVICE_SETUP_FAILED_MESSAGE],
  ])('maps %s', (_description, activationError, expectedMessage) => {
    expect(describeActivationError(activationError)).toBe(expectedMessage);
  });

  it('never leaks the error message (URLs, HTTP details)', () => {
    const message = describeActivationError(
      new Error('fetch https://api.example.test/scanner/activate failed: HTTP 500'),
    );
    expect(message).not.toMatch(/https?:|HTTP|example/);
  });
});
