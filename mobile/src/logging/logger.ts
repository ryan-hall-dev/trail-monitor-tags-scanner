// The only way the app logs (CLAUDE.md: "No PII in logs"). Every event name and context value is
// sanitized before it reaches the sink:
// - values under sensitive keys (tokens, codes, QR IDs, names, phones, keys, payloads) are dropped;
// - strings have QR IDs / hex secrets, bearer tokens, opaque tokens and phone numbers masked;
// - errors are reduced to their kind, a constant-style code and schema field paths. Messages are
//   never logged, because they can quote user input or server responses.
// Pass identifiers of what happened (event names, counts, statuses, durations), never payloads.

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type MinimumLogLevel = LogLevel | 'silent';
export type LogContext = Record<string, unknown>;

export interface LogRecord {
  level: LogLevel;
  event: string;
  context?: LogContext;
}

export type LogSink = (record: LogRecord) => void;

export interface Logger {
  debug(event: string, context?: LogContext): void;
  info(event: string, context?: LogContext): void;
  warn(event: string, context?: LogContext): void;
  error(event: string, context?: LogContext): void;
}

const SEVERITY_BY_LEVEL: Record<MinimumLogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: Number.POSITIVE_INFINITY,
};

const REDACTED_VALUE = '[REDACTED]';
const MAXIMUM_SANITIZE_DEPTH = 6;

// Compared against keys lowercased with non-alphanumerics removed, so `qr_id`, `qrId` and `QR-ID`
// all match. Over-redaction is the safe failure.
const SENSITIVE_KEY_FRAGMENTS = [
  'token',
  'authorization',
  'activationcode',
  'qrid',
  'name',
  'phone',
  'emergencycontact',
  'email',
  'uuid',
  'secret',
  'password',
  'payload',
  'body',
];
const SENSITIVE_KEY_SUFFIXES = ['key'];
const PAYLOAD_KEYS = new Set(['data', 'request', 'response']);

const BEARER_TOKEN_PATTERN = /\bBearer\s+[^\s,;"']+/gi;
// 64-hex QR IDs, their hashes and hex database keys.
const LONG_HEX_PATTERN = /\b[0-9a-f]{32,}\b/gi;
// Long mixed letter+digit runs: API tokens, activation codes.
const OPAQUE_TOKEN_CANDIDATE_PATTERN = /[A-Za-z0-9_-]{20,}/g;
const PHONE_NUMBER_CANDIDATE_PATTERN = /\+?\d[\d\s().-]{5,}\d/g;
const MINIMUM_PHONE_NUMBER_DIGITS = 7;
const ISO_DATE_PREFIX_PATTERN = /^\d{4}-\d{2}-\d{2}(\D|$)/;
const ERROR_CODE_PATTERN = /^[A-Z][A-Z0-9_]*$/;

function isSensitiveKey(key: string): boolean {
  const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return (
    PAYLOAD_KEYS.has(normalizedKey) ||
    SENSITIVE_KEY_FRAGMENTS.some((fragment) => normalizedKey.includes(fragment)) ||
    SENSITIVE_KEY_SUFFIXES.some((suffix) => normalizedKey.endsWith(suffix))
  );
}

function maskOpaqueToken(candidate: string): string {
  const looksLikeToken = /\d/.test(candidate) && /[A-Za-z]/.test(candidate);
  return looksLikeToken ? '[REDACTED_TOKEN]' : candidate;
}

function maskPhoneNumber(candidate: string): string {
  const digitCount = candidate.replace(/\D/g, '').length;
  const isPhoneNumber =
    digitCount >= MINIMUM_PHONE_NUMBER_DIGITS && !ISO_DATE_PREFIX_PATTERN.test(candidate);
  return isPhoneNumber ? '[REDACTED_PHONE]' : candidate;
}

export function redactSensitiveText(text: string): string {
  return text
    .replace(BEARER_TOKEN_PATTERN, 'Bearer [REDACTED]')
    .replace(LONG_HEX_PATTERN, '[REDACTED_HEX]')
    .replace(OPAQUE_TOKEN_CANDIDATE_PATTERN, maskOpaqueToken)
    .replace(PHONE_NUMBER_CANDIDATE_PATTERN, maskPhoneNumber);
}

// Explicit `name`s survive minification; constructor names do not, so they are the fallback.
function getErrorKind(error: Error): string {
  if (error.name !== '' && error.name !== 'Error') return error.name;
  return error.constructor?.name || 'Error';
}

// Zod-style issues: `[{ path: ['riders', 0, 'phone'] }]` becomes `['riders.0.phone']`.
function getSchemaFieldPaths(error: Error): string[] {
  const issues: unknown = (error as { issues?: unknown }).issues;
  if (!Array.isArray(issues)) return [];
  return issues.flatMap((issue: unknown) => {
    const path: unknown = (issue as { path?: unknown } | null)?.path;
    return Array.isArray(path) ? [path.map(String).join('.')] : [];
  });
}

function describeError(error: Error, depth: number, visited: WeakSet<object>): LogContext {
  const errorDescription: LogContext = { errorKind: redactSensitiveText(getErrorKind(error)) };
  const errorCode: unknown = (error as { code?: unknown }).code;
  if (typeof errorCode === 'string' && ERROR_CODE_PATTERN.test(errorCode)) {
    errorDescription.errorCode = errorCode;
  }
  const fieldPaths = getSchemaFieldPaths(error);
  if (fieldPaths.length > 0) {
    errorDescription.fieldPaths = fieldPaths.map(redactSensitiveText);
  }
  if (error.cause !== undefined) {
    errorDescription.cause = sanitizeLogValue(error.cause, depth + 1, visited);
  }
  return errorDescription;
}

function sanitizeLogValue(value: unknown, depth: number, visited: WeakSet<object>): unknown {
  if (typeof value === 'string') return redactSensitiveText(value);
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value === undefined) return undefined;
  if (typeof value === 'bigint') return redactSensitiveText(value.toString());
  if (typeof value !== 'object') return `[${typeof value}]`;
  if (depth > MAXIMUM_SANITIZE_DEPTH) return '[Truncated]';
  if (visited.has(value)) return '[Circular]';
  visited.add(value);

  if (value instanceof Error) return describeError(value, depth, visited);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogValue(item, depth + 1, visited));
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return '[Object]';

  const sanitizedObject: LogContext = {};
  for (const [key, nestedValue] of Object.entries(value)) {
    const safeKey = redactSensitiveText(key);
    sanitizedObject[safeKey] = isSensitiveKey(key)
      ? REDACTED_VALUE
      : sanitizeLogValue(nestedValue, depth + 1, visited);
  }
  return sanitizedObject;
}

export function sanitizeLogContext(context: LogContext): LogContext {
  return sanitizeLogValue(context, 0, new WeakSet()) as LogContext;
}

export function createLogger(options: { sink: LogSink; minimumLevel: MinimumLogLevel }): Logger {
  const minimumSeverity = SEVERITY_BY_LEVEL[options.minimumLevel];
  const log = (level: LogLevel, event: string, context?: LogContext) => {
    if (SEVERITY_BY_LEVEL[level] < minimumSeverity) return;
    const record: LogRecord = { level, event: redactSensitiveText(event) };
    if (context !== undefined) record.context = sanitizeLogContext(context);
    options.sink(record);
  };
  return {
    debug: (event, context) => log('debug', event, context),
    info: (event, context) => log('info', event, context),
    warn: (event, context) => log('warn', event, context),
    error: (event, context) => log('error', event, context),
  };
}

const consoleSink: LogSink = ({ level, event, context }) => {
  const message = `[TMT] ${event}`;
  if (context === undefined) {
    console[level](message);
  } else {
    console[level](message, context);
  }
};

// Silent under Jest unless TMT_LOG_IN_TESTS=1; everything in dev builds; warnings and errors in
// release builds.
function getDefaultMinimumLevel(): MinimumLogLevel {
  if (process.env.NODE_ENV === 'test') {
    return process.env.TMT_LOG_IN_TESTS === '1' ? 'debug' : 'silent';
  }
  return __DEV__ ? 'debug' : 'warn';
}

export const logger: Logger = createLogger({
  sink: consoleSink,
  minimumLevel: getDefaultMinimumLevel(),
});
