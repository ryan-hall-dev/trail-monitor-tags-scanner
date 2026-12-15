import { createLogger, logger, type LogRecord } from '../../src/logging/logger';

// Synthetic values only; none of these are real people, tags or credentials.
const SAMPLE_QR_ID = 'a3f1c2d4e5b6a7980123456789abcdef0123456789abcdef0123456789abcdef';
// Built at runtime so secret scanners don't mistake the synthetic value for a real key.
const SAMPLE_BEARER_VALUE = ['synthetic', 'bearer', 'value', '9f8e7d6c5b4a3928'].join('_');
const SAMPLE_RIDER_NAME = 'Jamie Example';
const SAMPLE_PHONE_NUMBER = '+44 7700 900123';

function createCapturingLogger() {
  const capturedRecords: LogRecord[] = [];
  const capturingLogger = createLogger({
    sink: (record) => capturedRecords.push(record),
    minimumLevel: 'debug',
  });
  const serializeCapturedRecords = () => JSON.stringify(capturedRecords);
  return { capturingLogger, capturedRecords, serializeCapturedRecords };
}

describe('logger redaction', () => {
  it('drops values under sensitive keys in any casing style', () => {
    const { capturingLogger, capturedRecords } = createCapturingLogger();
    capturingLogger.info('sensitive_keys', {
      token: SAMPLE_BEARER_VALUE,
      authorization: `Bearer ${SAMPLE_BEARER_VALUE}`,
      authentication_token: SAMPLE_BEARER_VALUE,
      activation_code: 'ABCD-1234',
      qr_id: SAMPLE_QR_ID,
      qrId: SAMPLE_QR_ID,
      qrIdHash: SAMPLE_QR_ID,
      rider_name: SAMPLE_RIDER_NAME,
      riderName: SAMPLE_RIDER_NAME,
      name: SAMPLE_RIDER_NAME,
      phone: SAMPLE_PHONE_NUMBER,
      ice_name: SAMPLE_RIDER_NAME,
      ice_phone: SAMPLE_PHONE_NUMBER,
      emergencyContact: { name: SAMPLE_RIDER_NAME, phone: SAMPLE_PHONE_NUMBER },
      databaseKey: "x'00ff'",
      scannerUuid: '8f14e45f-ceea-467a-9a3e-1c2b3d4e5f60',
      responseBody: { riders: [] },
      payload: { qr_id: SAMPLE_QR_ID },
    });

    const loggedContext = capturedRecords[0]?.context ?? {};
    for (const loggedValue of Object.values(loggedContext)) {
      expect(loggedValue).toBe('[REDACTED]');
    }
    expect(Object.keys(loggedContext)).toHaveLength(18);
  });

  it('redacts sensitive keys inside nested objects and arrays', () => {
    const { capturingLogger, capturedRecords } = createCapturingLogger();
    capturingLogger.info('nested', {
      riders: [{ riderName: SAMPLE_RIDER_NAME, tagStatus: 'valid' }],
      sync: { attempt: 2, details: { phone: SAMPLE_PHONE_NUMBER } },
    });

    expect(capturedRecords[0]?.context).toEqual({
      riders: [{ riderName: '[REDACTED]', tagStatus: 'valid' }],
      sync: { attempt: 2, details: { phone: '[REDACTED]' } },
    });
  });

  it('masks 64-hex QR IDs inside free text and the event name', () => {
    const { capturingLogger, capturedRecords, serializeCapturedRecords } = createCapturingLogger();
    capturingLogger.warn(`lookup_failed ${SAMPLE_QR_ID}`, {
      note: `scanned ${SAMPLE_QR_ID.toUpperCase()} twice`,
    });

    expect(serializeCapturedRecords()).not.toMatch(/[0-9a-f]{64}/i);
    expect(capturedRecords[0]?.event).toBe('lookup_failed [REDACTED_HEX]');
    expect(capturedRecords[0]?.context).toEqual({ note: 'scanned [REDACTED_HEX] twice' });
  });

  it('masks bearer tokens and opaque tokens inside free text', () => {
    const { capturingLogger, capturedRecords } = createCapturingLogger();
    capturingLogger.info('request', {
      header: `Bearer ${SAMPLE_BEARER_VALUE}`,
      note: `retrying with ${SAMPLE_BEARER_VALUE}`,
    });

    expect(capturedRecords[0]?.context).toEqual({
      header: 'Bearer [REDACTED]',
      note: 'retrying with [REDACTED_TOKEN]',
    });
  });

  it('masks phone-number-like strings but keeps dates, versions and short numbers', () => {
    const { capturingLogger, capturedRecords } = createCapturingLogger();
    capturingLogger.info('phones', {
      international: `call ${SAMPLE_PHONE_NUMBER} now`,
      national: 'ring (01632) 960-001',
      plainDigits: '07700900123',
      isoTimestamp: '2026-12-15T10:30:00.000Z',
      appVersion: '1.0.0',
      httpStatus: '503',
      numericCount: 1234567,
    });

    expect(capturedRecords[0]?.context).toEqual({
      international: 'call [REDACTED_PHONE] now',
      national: 'ring ([REDACTED_PHONE]',
      plainDigits: '[REDACTED_PHONE]',
      isoTimestamp: '2026-12-15T10:30:00.000Z',
      appVersion: '1.0.0',
      httpStatus: '503',
      numericCount: 1234567,
    });
  });

  it('logs only the kind, code and field paths of errors, never their messages', () => {
    class DeviceRevokedError extends Error {}
    const contractError = Object.assign(
      new Error(`rider ${SAMPLE_RIDER_NAME} has bad phone ${SAMPLE_PHONE_NUMBER}`),
      {
        name: 'ContractError',
        issues: [{ path: ['riders', 0, 'emergency_contact', 'phone'], message: 'bad' }],
      },
    );
    const sqliteError = Object.assign(new Error(`no such row ${SAMPLE_QR_ID}`), {
      code: 'E_SQLITE_DELETE_DATABASE',
    });
    const { capturingLogger, capturedRecords, serializeCapturedRecords } = createCapturingLogger();

    capturingLogger.error('scan_failed', {
      error: new DeviceRevokedError(`token ${SAMPLE_BEARER_VALUE} revoked`),
      contractError,
      sqliteError,
      wrapped: new Error('outer', { cause: new TypeError(SAMPLE_RIDER_NAME) }),
    });

    expect(capturedRecords[0]?.context).toEqual({
      error: { errorKind: 'DeviceRevokedError' },
      contractError: {
        errorKind: 'ContractError',
        fieldPaths: ['riders.0.emergency_contact.phone'],
      },
      sqliteError: { errorKind: 'Error', errorCode: 'E_SQLITE_DELETE_DATABASE' },
      wrapped: { errorKind: 'Error', cause: { errorKind: 'TypeError' } },
    });
    expect(serializeCapturedRecords()).not.toContain(SAMPLE_RIDER_NAME);
    expect(serializeCapturedRecords()).not.toContain('revoked');
  });

  it('survives circular and deeply nested context without leaking', () => {
    const circularContext: Record<string, unknown> = { attempt: 1 };
    circularContext.self = circularContext;
    let deeplyNested: Record<string, unknown> = { phone: SAMPLE_PHONE_NUMBER };
    for (let level = 0; level < 10; level += 1) deeplyNested = { level: deeplyNested };
    const { capturingLogger, serializeCapturedRecords } = createCapturingLogger();

    capturingLogger.debug('edge_cases', { circularContext, deeplyNested });

    expect(serializeCapturedRecords()).toContain('[Circular]');
    expect(serializeCapturedRecords()).toContain('[Truncated]');
    expect(serializeCapturedRecords()).not.toContain('7700');
  });
});

describe('logger levels and sinks', () => {
  it('drops records below the minimum level and logs nothing when silent', () => {
    const capturedLevels: string[] = [];
    const warnLogger = createLogger({
      sink: (record) => capturedLevels.push(record.level),
      minimumLevel: 'warn',
    });
    warnLogger.debug('a');
    warnLogger.info('b');
    warnLogger.warn('c');
    warnLogger.error('d');
    expect(capturedLevels).toEqual(['warn', 'error']);

    const silentLogger = createLogger({
      sink: (record) => capturedLevels.push(record.level),
      minimumLevel: 'silent',
    });
    silentLogger.error('e');
    expect(capturedLevels).toEqual(['warn', 'error']);
  });

  it('keeps the default logger silent under Jest', () => {
    const consoleSpies = (['debug', 'info', 'warn', 'error'] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation(() => undefined),
    );

    logger.debug('quiet');
    logger.info('quiet');
    logger.warn('quiet');
    logger.error('quiet', { error: new Error('x') });

    for (const consoleSpy of consoleSpies) {
      expect(consoleSpy).not.toHaveBeenCalled();
      consoleSpy.mockRestore();
    }
  });
});
