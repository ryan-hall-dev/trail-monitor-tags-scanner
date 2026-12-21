// Typed API errors and the ONE table that maps HTTP failures onto them (CLAUDE.md "API errors";
// plan Decisions "Error mapping"). Callers branch on the error class:
// - NetworkError / ContractError: fall back to the offline roster.
// - TagNotFoundError: unknown tag (Invalid QR "Tag not found"), no fallback.
// - DeviceRevokedError: the only error that leads to a device wipe.
// - ClubInactiveError: the scanner's cluster has no active clubs; never wipes, never uses the roster.
// - TagConflictError: reportTag 409 (tag already replaced, or already reported with another reason).
// - ActivationCode*Error: shown on the activation screen; they never wipe.
// Messages never quote request or response content (they could hold personal data).

export type ApiEndpointName = 'activate' | 'lookup' | 'roster' | 'reportTag';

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

// Activate is throttled (5 per minute per IP). Not a network failure and not a code rejection.
export class ActivationRateLimitedError extends ApiError {
  readonly code = 'ACTIVATION_RATE_LIMITED';
  constructor(readonly httpStatus: number) {
    super(`Activation was rate limited (HTTP ${httpStatus}).`);
    this.name = 'ActivationRateLimitedError';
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

// The scanner's club cluster has no active clubs (middleware 403). The device itself is still authorised, so this
// never wipes.
export class ClubInactiveError extends ApiError {
  readonly code = 'CLUB_INACTIVE';
  constructor(
    readonly endpointName: ApiEndpointName,
    readonly httpStatus: number,
  ) {
    super(`The cluster has no active clubs (${endpointName}, HTTP ${httpStatus}).`);
    this.name = 'ClubInactiveError';
  }
}

// The tag is unknown to this device's cluster (also used for other clusters' tags).
export class TagNotFoundError extends ApiError {
  readonly code = 'TAG_NOT_FOUND';
  constructor(readonly httpStatus: number) {
    super(`The tag was not found for this cluster (HTTP ${httpStatus}).`);
    this.name = 'TagNotFoundError';
  }
}

// reportTag 409: the tag was already replaced, or already reported with a different reason (the two
// cannot be told apart from the status). Only the reportTag endpoint maps 409 here.
export class TagConflictError extends ApiError {
  readonly code = 'TAG_CONFLICT';
  constructor(readonly httpStatus: number) {
    super(`The tag report conflicts with the tag's current state (HTTP ${httpStatus}).`);
    this.name = 'TagConflictError';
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
// The mapping table. Verified from the backend source on 2026-12-18; the live run (plan task 5.2)
// still has to confirm it against the deployed platform.
// - activate: only 422 (bad format, unknown, used, revoked or expired code: one identical body, so
//   the app cannot tell the causes apart) and 429 (throttle). A 404 means a wrong URL.
// - lookup / roster (scanner middleware): 401 = missing/unknown token or revoked device; 403 = the
//   cluster has no active clubs (not a revoked device). A revoked TAG is a 200 with tag_status 'revoked'.
// - lookup 404 = unknown tag or another cluster's tag (indistinguishable).
// - 429 anywhere else, 5xx and 408 = temporary failure (offline fallback / retry later).
// - reportTag (from dad 2026-12-21, NOT exercised live: ASSUMED): 401 = token missing/unknown or
//   revoked device (the only wipe); 403 = the cluster has no active clubs; 404 = no such tag in the
//   cluster (another cluster's tag too); 409 = tag already replaced, or already reported with a
//   different reason (this endpoint only; lookup and roster keep 409 as unexpected); 422 = malformed
//   inventory number or reason (kept as unexpected_status, the caller tells it apart by httpStatus
//   422). 429 was not listed by dad: generic rate limit below.
// - Anything else is an unexpected status (ContractError).
// ---------------------------------------------------------------------------------------------

export type HttpFailureOutcome =
  | 'activation_code_rejected'
  | 'activation_rate_limited'
  | 'device_revoked'
  | 'club_inactive'
  | 'tag_not_found'
  | 'tag_conflict'
  | 'network_server_error'
  | 'network_rate_limited'
  | 'unexpected_status';

const HTTP_FAILURE_OUTCOME_BY_ENDPOINT_AND_STATUS: {
  readonly [EndpointName in ApiEndpointName]: Readonly<Partial<Record<number, HttpFailureOutcome>>>;
} = {
  activate: {
    422: 'activation_code_rejected',
    429: 'activation_rate_limited',
  },
  lookup: {
    401: 'device_revoked',
    403: 'club_inactive',
    404: 'tag_not_found',
  },
  roster: {
    401: 'device_revoked',
    403: 'club_inactive',
  },
  reportTag: {
    401: 'device_revoked',
    403: 'club_inactive',
    404: 'tag_not_found',
    409: 'tag_conflict',
    // Explicit row: a malformed number is a generic ContractError carrying httpStatus 422.
    422: 'unexpected_status',
  },
};

export function resolveHttpFailureOutcome(
  endpointName: ApiEndpointName,
  httpStatus: number,
): HttpFailureOutcome {
  const tableOutcome = HTTP_FAILURE_OUTCOME_BY_ENDPOINT_AND_STATUS[endpointName][httpStatus];
  if (tableOutcome !== undefined) return tableOutcome;
  if (httpStatus >= 500 || httpStatus === 408) return 'network_server_error';
  if (httpStatus === 429) return 'network_rate_limited';
  // Includes an activate 404 (wrong URL, a dead tunnel's page): "couldn't reach the server", never
  // "code rejected".
  return 'unexpected_status';
}

export function createApiErrorForOutcome(
  endpointName: ApiEndpointName,
  outcome: HttpFailureOutcome,
  httpStatus: number,
): ApiError {
  switch (outcome) {
    case 'activation_code_rejected':
      return new ActivationCodeRejectedError(httpStatus);
    case 'activation_rate_limited':
      return new ActivationRateLimitedError(httpStatus);
    case 'device_revoked':
      return new DeviceRevokedError(endpointName, httpStatus);
    case 'club_inactive':
      return new ClubInactiveError(endpointName, httpStatus);
    case 'tag_not_found':
      return new TagNotFoundError(httpStatus);
    case 'tag_conflict':
      return new TagConflictError(httpStatus);
    case 'network_server_error':
      return new NetworkError(endpointName, 'server_error', { httpStatus });
    case 'network_rate_limited':
      return new NetworkError(endpointName, 'rate_limited', { httpStatus });
    case 'unexpected_status':
      return new ContractError(endpointName, 'unexpected_status', { httpStatus });
  }
}
