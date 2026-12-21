import {
  ActivationCodeRejectedError,
  ActivationRateLimitedError,
  ClubInactiveError,
  ContractError,
  createApiErrorForOutcome,
  DeviceRevokedError,
  NetworkError,
  RequestCancelledError,
  resolveHttpFailureOutcome,
  TagConflictError,
  TagNotFoundError,
} from '../../src/api/errors';
import { createLogger, type LogRecord } from '../../src/logging/logger';

describe('resolveHttpFailureOutcome (verified from backend source 2026-12-17)', () => {
  it.each([
    ['activate', 422, 'activation_code_rejected'],
    ['activate', 429, 'activation_rate_limited'],
    // The backend never answers these on activate: a 404 is a wrong URL (dead tunnel, missing route).
    ['activate', 401, 'unexpected_status'],
    ['activate', 403, 'unexpected_status'],
    ['activate', 404, 'unexpected_status'],
    ['activate', 410, 'unexpected_status'],
    ['activate', 500, 'network_server_error'],
    ['lookup', 401, 'device_revoked'],
    ['lookup', 403, 'club_inactive'],
    ['lookup', 404, 'tag_not_found'],
    ['lookup', 422, 'unexpected_status'],
    ['lookup', 429, 'network_rate_limited'],
    ['lookup', 599, 'network_server_error'],
    ['lookup', 400, 'unexpected_status'],
    ['roster', 401, 'device_revoked'],
    ['roster', 403, 'club_inactive'],
    ['roster', 404, 'unexpected_status'],
    ['roster', 408, 'network_server_error'],
    ['roster', 429, 'network_rate_limited'],
    // 409 is a conflict on reportTag only; everywhere else it stays unexpected.
    ['lookup', 409, 'unexpected_status'],
    ['roster', 409, 'unexpected_status'],
    ['activate', 409, 'unexpected_status'],
    ['reportTag', 401, 'device_revoked'],
    ['reportTag', 403, 'club_inactive'],
    ['reportTag', 404, 'tag_not_found'],
    ['reportTag', 409, 'tag_conflict'],
    ['reportTag', 422, 'unexpected_status'],
    ['reportTag', 429, 'network_rate_limited'],
    ['reportTag', 408, 'network_server_error'],
    ['reportTag', 500, 'network_server_error'],
    ['reportTag', 400, 'unexpected_status'],
  ] as const)('%s HTTP %i -> %s', (endpoint, httpStatus, expected) => {
    expect(resolveHttpFailureOutcome(endpoint, httpStatus)).toBe(expected);
  });

  it('never resolves an activation status to a device wipe or a club-inactive state', () => {
    for (let httpStatus = 400; httpStatus < 600; httpStatus += 1) {
      expect(resolveHttpFailureOutcome('activate', httpStatus)).not.toMatch(
        /device_revoked|club_inactive/,
      );
    }
  });

  it('never resolves a reportTag status other than 401 to a device wipe', () => {
    for (let httpStatus = 200; httpStatus < 600; httpStatus += 1) {
      if (httpStatus === 401) continue;
      expect(resolveHttpFailureOutcome('reportTag', httpStatus)).not.toBe('device_revoked');
    }
  });

  it('never resolves club inactivity (403) to a wipe on lookup or roster', () => {
    expect(resolveHttpFailureOutcome('lookup', 403)).not.toBe('device_revoked');
    expect(resolveHttpFailureOutcome('roster', 403)).not.toBe('device_revoked');
  });
});

describe('createApiErrorForOutcome', () => {
  it.each([
    ['activation_code_rejected', ActivationCodeRejectedError],
    ['activation_rate_limited', ActivationRateLimitedError],
    ['device_revoked', DeviceRevokedError],
    ['club_inactive', ClubInactiveError],
    ['tag_not_found', TagNotFoundError],
    ['tag_conflict', TagConflictError],
    ['network_server_error', NetworkError],
    ['network_rate_limited', NetworkError],
    ['unexpected_status', ContractError],
  ] as const)('%s -> %p', (outcome, expectedErrorClass) => {
    expect(createApiErrorForOutcome('lookup', outcome, 499)).toBeInstanceOf(expectedErrorClass);
  });
});

describe('error identity for logging', () => {
  it('gives every error a stable name and constant code that the logger keeps', () => {
    const allErrors = [
      new ActivationCodeRejectedError(422),
      new ActivationRateLimitedError(429),
      new ClubInactiveError('roster', 403),
      new DeviceRevokedError('roster', 401),
      new TagNotFoundError(404),
      new TagConflictError(409),
      new NetworkError('lookup', 'timeout'),
      new ContractError('roster', 'schema_mismatch', { issues: [{ path: ['data', 0] }] }),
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
      { errorKind: 'ActivationRateLimitedError', errorCode: 'ACTIVATION_RATE_LIMITED' },
      { errorKind: 'ClubInactiveError', errorCode: 'CLUB_INACTIVE' },
      { errorKind: 'DeviceRevokedError', errorCode: 'DEVICE_REVOKED' },
      { errorKind: 'TagNotFoundError', errorCode: 'TAG_NOT_FOUND' },
      { errorKind: 'TagConflictError', errorCode: 'TAG_CONFLICT' },
      { errorKind: 'NetworkError', errorCode: 'NETWORK_ERROR' },
      { errorKind: 'ContractError', errorCode: 'CONTRACT_ERROR', fieldPaths: ['data.0'] },
      { errorKind: 'RequestCancelledError', errorCode: 'REQUEST_CANCELLED' },
    ]);
  });
});
