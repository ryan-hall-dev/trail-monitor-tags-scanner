import {
  ActivationCodeExpiredError,
  ActivationCodeRejectedError,
  ContractError,
  createApiErrorForOutcome,
  DeviceRevokedError,
  NetworkError,
  RequestCancelledError,
  resolveHttpFailureOutcome,
  resolveLookupForbiddenRecheck,
  TagNotFoundError,
} from '../../src/api/errors';
import { createLogger, type LogRecord } from '../../src/logging/logger';

describe('resolveHttpFailureOutcome (ASSUMED table)', () => {
  it.each([
    ['activate', 401, undefined, 'activation_code_rejected'],
    ['activate', 403, undefined, 'activation_code_rejected'],
    ['activate', 404, undefined, 'activation_code_rejected'],
    ['activate', 422, undefined, 'activation_code_rejected'],
    ['activate', 410, undefined, 'activation_code_expired'],
    ['activate', 422, { message: 'Code EXPIRED' }, 'activation_code_expired'],
    ['activate', 404, { errorCode: 'activation_code_expired' }, 'activation_code_expired'],
    ['activate', 500, { message: 'expired' }, 'network_server_error'],
    ['lookup', 401, undefined, 'device_revoked'],
    ['lookup', 403, undefined, 'recheck_device_access'],
    ['lookup', 404, undefined, 'tag_not_found'],
    ['roster', 401, undefined, 'device_revoked'],
    ['roster', 403, undefined, 'device_revoked'],
    ['roster', 404, undefined, 'unexpected_status'],
    ['roster', 408, undefined, 'network_server_error'],
    ['roster', 429, undefined, 'network_rate_limited'],
    ['lookup', 599, undefined, 'network_server_error'],
    ['lookup', 400, undefined, 'unexpected_status'],
  ] as const)('%s HTTP %i with JSON body %j -> %s', (endpoint, httpStatus, errorBody, expected) => {
    expect(
      resolveHttpFailureOutcome(endpoint, { httpStatus, responseBodyIsJson: true, errorBody }),
    ).toBe(expected);
  });

  // Regression (live check): a dead tunnel answered the activate call with a non-JSON 404 and the
  // app said the code "wasn't recognised". Only a JSON 404 (Laravel's own answer) rejects the code.
  it('treats a non-JSON activate 404 as an unexpected status, not a rejected code', () => {
    expect(
      resolveHttpFailureOutcome('activate', { httpStatus: 404, responseBodyIsJson: false }),
    ).toBe('unexpected_status');
  });

  it.each([
    ['activate', 401, 'activation_code_rejected'],
    ['activate', 403, 'activation_code_rejected'],
    ['activate', 422, 'activation_code_rejected'],
    ['activate', 410, 'activation_code_expired'],
    ['lookup', 404, 'tag_not_found'],
  ] as const)('keeps %s HTTP %i -> %s without a JSON body', (endpoint, httpStatus, expected) => {
    expect(resolveHttpFailureOutcome(endpoint, { httpStatus, responseBodyIsJson: false })).toBe(
      expected,
    );
  });

  it('never resolves an activation status to a device wipe', () => {
    for (let httpStatus = 400; httpStatus < 600; httpStatus += 1) {
      for (const responseBodyIsJson of [true, false]) {
        expect(resolveHttpFailureOutcome('activate', { httpStatus, responseBodyIsJson })).not.toBe(
          'device_revoked',
        );
      }
    }
  });
});

describe('createApiErrorForOutcome', () => {
  it.each([
    ['activation_code_rejected', ActivationCodeRejectedError],
    ['activation_code_expired', ActivationCodeExpiredError],
    ['device_revoked', DeviceRevokedError],
    ['tag_not_found', TagNotFoundError],
    ['network_server_error', NetworkError],
    ['network_rate_limited', NetworkError],
    ['unexpected_status', ContractError],
  ] as const)('%s -> %p', (outcome, expectedErrorClass) => {
    expect(createApiErrorForOutcome('lookup', outcome, 499)).toBeInstanceOf(expectedErrorClass);
  });
});

describe('resolveLookupForbiddenRecheck', () => {
  it.each([401, 403])('roster %i proves revocation', (httpStatus) => {
    expect(resolveLookupForbiddenRecheck({ httpStatus })).toBeInstanceOf(DeviceRevokedError);
  });

  it.each([
    { httpStatus: 200 },
    { httpStatus: 404 },
    { httpStatus: 500 },
    'request_failed' as const,
  ])('anything else (%p) means an unknown tag, never a wipe', (recheckResult) => {
    expect(resolveLookupForbiddenRecheck(recheckResult)).toBeInstanceOf(TagNotFoundError);
  });
});

describe('error identity for logging', () => {
  it('gives every error a stable name and constant code that the logger keeps', () => {
    const allErrors = [
      new ActivationCodeRejectedError(422),
      new ActivationCodeExpiredError(410),
      new DeviceRevokedError('roster', 401),
      new TagNotFoundError(404),
      new NetworkError('lookup', 'timeout'),
      new ContractError('roster', 'schema_mismatch', { issues: [{ path: ['riders', 0] }] }),
      new RequestCancelledError('roster'),
    ];
    const logRecords: LogRecord[] = [];
    const testLogger = createLogger({
      sink: (record) => logRecords.push(record),
      minimumLevel: 'debug',
    });

    for (const error of allErrors) testLogger.error('api.failed', { error });

    expect(logRecords.map((record) => record.context?.error)).toEqual([
      { errorKind: 'ActivationCodeRejectedError', errorCode: 'ACTIVATION_CODE_REJECTED' },
      { errorKind: 'ActivationCodeExpiredError', errorCode: 'ACTIVATION_CODE_EXPIRED' },
      { errorKind: 'DeviceRevokedError', errorCode: 'DEVICE_REVOKED' },
      { errorKind: 'TagNotFoundError', errorCode: 'TAG_NOT_FOUND' },
      { errorKind: 'NetworkError', errorCode: 'NETWORK_ERROR' },
      { errorKind: 'ContractError', errorCode: 'CONTRACT_ERROR', fieldPaths: ['riders.0'] },
      { errorKind: 'RequestCancelledError', errorCode: 'REQUEST_CANCELLED' },
    ]);
  });
});
