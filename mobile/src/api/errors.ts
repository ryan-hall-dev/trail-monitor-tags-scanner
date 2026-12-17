// Typed API errors and the ONE table that maps HTTP failures onto them (CLAUDE.md "API errors";
// plan Decisions "Error mapping"). Callers branch on the error class:
// - NetworkError / ContractError: fall back to the offline roster.
// - TagNotFoundError: Unable to verify (unknown tag), no fallback.
// - DeviceRevokedError: the only error that leads to a device wipe.
// - ActivationCode*Error: shown on the activation screen; they never wipe.
// Messages never quote request or response content (they could hold personal data).

export type ApiEndpointName = 'activate' | 'lookup' | 'roster';

export abstract class ApiError extends Error {
  // A constant-style code the central logger is allowed to log.
  abstract readonly code: string;
}

export class ActivationCodeRejectedError extends ApiError {
  readonly code = 'ACTIVATION_CODE_REJECTED';
  constructor(readonly httpStatus: number) {
    super(`The activation code was rejected (HTTP ${httpStatus}).`);
    this.name = 'ActivationCodeRejectedError';
  }
}

export class ActivationCodeExpiredError extends ApiError {
  readonly code = 'ACTIVATION_CODE_EXPIRED';
  constructor(readonly httpStatus: number) {
    super(`The activation code has expired (HTTP ${httpStatus}).`);
    this.name = 'ActivationCodeExpiredError';
  }
}

export class DeviceRevokedError extends ApiError {
  readonly code = 'DEVICE_REVOKED';
  constructor(
    readonly endpointName: ApiEndpointName,
    readonly httpStatus: number,
  ) {
    super(
      `The backend rejected this device's credentials on ${endpointName} (HTTP ${httpStatus}).`,
    );
    this.name = 'DeviceRevokedError';
  }
}

// The tag is unknown to this device's club (also used for other clubs' tags): Unable to verify.
export class TagNotFoundError extends ApiError {
  readonly code = 'TAG_NOT_FOUND';
  constructor(readonly httpStatus: number) {
    super(`The tag was not found for this club (HTTP ${httpStatus}).`);
    this.name = 'TagNotFoundError';
  }
}

export type NetworkFailureKind = 'timeout' | 'connection_failed' | 'server_error' | 'rate_limited';

export class NetworkError extends ApiError {
  readonly code = 'NETWORK_ERROR';
  readonly httpStatus: number | undefined;
  constructor(
    readonly endpointName: ApiEndpointName,
    readonly failureKind: NetworkFailureKind,
    options?: { httpStatus?: number; cause?: unknown },
  ) {
    super(`The ${endpointName} request failed: ${failureKind}.`, { cause: options?.cause });
    this.name = 'NetworkError';
    this.httpStatus = options?.httpStatus;
  }
}

interface SchemaIssueLocation {
  path: readonly PropertyKey[];
}

// The response did not match the contract (unexpected status, non-JSON body or schema mismatch).
// `issues` carries zod issues so the logger can report field paths (never values).
export class ContractError extends ApiError {
  readonly code = 'CONTRACT_ERROR';
  readonly httpStatus: number | undefined;
  readonly issues: readonly SchemaIssueLocation[];
  constructor(
    readonly endpointName: ApiEndpointName,
    readonly problem: 'unexpected_status' | 'invalid_json' | 'schema_mismatch',
    options?: { httpStatus?: number; issues?: readonly SchemaIssueLocation[] },
  ) {
    super(`The ${endpointName} response broke the API contract: ${problem}.`);
    this.name = 'ContractError';
    this.httpStatus = options?.httpStatus;
    this.issues = options?.issues ?? [];
  }
}

// The caller aborted the request through its own AbortSignal (e.g. a wipe cancelling a sync).
// Not a network failure: callers must not retry or fall back.
export class RequestCancelledError extends ApiError {
  readonly code = 'REQUEST_CANCELLED';
  constructor(readonly endpointName: ApiEndpointName) {
    super(`The ${endpointName} request was cancelled by the caller.`);
    this.name = 'RequestCancelledError';
  }
}

// ---------------------------------------------------------------------------------------------
// The mapping table. ASSUMED until the live contract check (plan task 6.1): dad has not sent any
// error examples, so statuses and the expiry signal below are our best guess at a Laravel API.
// ---------------------------------------------------------------------------------------------

export type HttpFailureOutcome =
  | 'activation_code_rejected'
  | 'activation_code_expired'
  | 'device_revoked'
  | 'tag_not_found'
  // Lookup 403: re-check with GET /scanner/roster before deciding (see resolveLookupForbiddenRecheck).
  | 'recheck_device_access'
  | 'network_server_error'
  | 'network_rate_limited'
  | 'unexpected_status';

// Only lookup can ask for the re-check; the types keep activate and roster from ever returning it.
export type HttpFailureOutcomeForEndpoint<EndpointName extends ApiEndpointName> =
  EndpointName extends 'lookup' ? HttpFailureOutcome : HttpFailureOutcomeWithoutRecheck;

export type HttpFailureOutcomeWithoutRecheck = Exclude<HttpFailureOutcome, 'recheck_device_access'>;

// ASSUMED
const HTTP_FAILURE_OUTCOME_BY_ENDPOINT_AND_STATUS: {
  readonly [EndpointName in ApiEndpointName]: Readonly<
    Partial<Record<number, HttpFailureOutcomeForEndpoint<EndpointName>>>
  >;
} = {
  activate: {
    401: 'activation_code_rejected',
    403: 'activation_code_rejected',
    404: 'activation_code_rejected',
    410: 'activation_code_expired',
    422: 'activation_code_rejected',
  },
  lookup: {
    401: 'device_revoked',
    403: 'recheck_device_access',
    404: 'tag_not_found',
  },
  roster: {
    401: 'device_revoked',
    403: 'device_revoked',
  },
};

// ASSUMED: dad's error JSON shape is unknown. A body code like `activation_code_expired` or a
// message mentioning expiry upgrades a rejected activation code to an expired one.
const ACTIVATION_CODE_EXPIRED_BODY_PATTERN = /expired/i;

export interface ParsedApiErrorBody {
  message?: string;
  errorCode?: string;
}

function mentionsActivationCodeExpiry(errorBody: ParsedApiErrorBody | undefined): boolean {
  if (errorBody === undefined) return false;
  return [errorBody.errorCode, errorBody.message].some(
    (text) => text !== undefined && ACTIVATION_CODE_EXPIRED_BODY_PATTERN.test(text),
  );
}

// ASSUMED: Laravel answers `Accept: application/json` with a JSON body, even for a 404. A non-JSON
// activate 404 (e.g. a dead tunnel's HTML page or a missing route) says nothing about the code, so
// it is an unexpected status ("couldn't reach the server"), never "code not recognised".
const ACTIVATE_STATUSES_THAT_NEED_A_JSON_BODY_TO_REJECT_THE_CODE: ReadonlySet<number> = new Set([
  404,
]);

export interface HttpFailureResponse {
  httpStatus: number;
  responseBodyIsJson: boolean;
  errorBody?: ParsedApiErrorBody;
}

// ASSUMED
export function resolveHttpFailureOutcome<EndpointName extends ApiEndpointName>(
  endpointName: EndpointName,
  { httpStatus, responseBodyIsJson, errorBody }: HttpFailureResponse,
): HttpFailureOutcomeForEndpoint<EndpointName> {
  if (
    endpointName === 'activate' &&
    !responseBodyIsJson &&
    ACTIVATE_STATUSES_THAT_NEED_A_JSON_BODY_TO_REJECT_THE_CODE.has(httpStatus)
  ) {
    return 'unexpected_status';
  }
  const tableOutcome: HttpFailureOutcomeForEndpoint<EndpointName> | undefined =
    HTTP_FAILURE_OUTCOME_BY_ENDPOINT_AND_STATUS[endpointName][httpStatus];
  if (tableOutcome !== undefined && tableOutcome !== 'activation_code_rejected') {
    return tableOutcome;
  }
  // Every fallback below is valid for any endpoint; TypeScript cannot narrow the generic
  // conditional type on its own.
  return resolveFallbackOutcome(
    tableOutcome,
    httpStatus,
    errorBody,
  ) as HttpFailureOutcomeForEndpoint<EndpointName>;
}

function resolveFallbackOutcome(
  tableOutcome: 'activation_code_rejected' | undefined,
  httpStatus: number,
  errorBody: ParsedApiErrorBody | undefined,
): HttpFailureOutcomeWithoutRecheck {
  if (tableOutcome === 'activation_code_rejected') {
    return mentionsActivationCodeExpiry(errorBody)
      ? 'activation_code_expired'
      : 'activation_code_rejected';
  }
  if (httpStatus >= 500 || httpStatus === 408) return 'network_server_error';
  if (httpStatus === 429) return 'network_rate_limited';
  return 'unexpected_status';
}

// Turns every outcome except the lookup re-check into the error the caller throws.
export function createApiErrorForOutcome(
  endpointName: ApiEndpointName,
  outcome: HttpFailureOutcomeWithoutRecheck,
  httpStatus: number,
): ApiError {
  switch (outcome) {
    case 'activation_code_rejected':
      return new ActivationCodeRejectedError(httpStatus);
    case 'activation_code_expired':
      return new ActivationCodeExpiredError(httpStatus);
    case 'device_revoked':
      return new DeviceRevokedError(endpointName, httpStatus);
    case 'tag_not_found':
      return new TagNotFoundError(httpStatus);
    case 'network_server_error':
      return new NetworkError(endpointName, 'server_error', { httpStatus });
    case 'network_rate_limited':
      return new NetworkError(endpointName, 'rate_limited', { httpStatus });
    case 'unexpected_status':
      return new ContractError(endpointName, 'unexpected_status', { httpStatus });
  }
}

// ASSUMED. A 403 on lookup may mean "revoked" or just "not your club's tag". The roster re-check
// decides: only a 401/403 there proves the device is revoked; any other result (success, other
// status, network failure) means the scan is Unable to verify (unknown tag) and nothing is wiped.
export function resolveLookupForbiddenRecheck(
  recheckResult: { httpStatus: number } | 'request_failed',
): DeviceRevokedError | TagNotFoundError {
  const LOOKUP_FORBIDDEN_STATUS = 403;
  if (recheckResult !== 'request_failed') {
    // The re-check never reads the body; only the status decides.
    const recheckOutcome = resolveHttpFailureOutcome('roster', {
      httpStatus: recheckResult.httpStatus,
      responseBodyIsJson: false,
    });
    if (recheckOutcome === 'device_revoked') {
      return new DeviceRevokedError('lookup', LOOKUP_FORBIDDEN_STATUS);
    }
  }
  return new TagNotFoundError(LOOKUP_FORBIDDEN_STATUS);
}
