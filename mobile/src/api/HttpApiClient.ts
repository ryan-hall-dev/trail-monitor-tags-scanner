// The real ApiClient: fetch + per-request AbortController + timeout + zod-validated responses.
// HTTP failures go through the single mapping table in ./errors.
import type { ZodType } from 'zod';

import { logger } from '../logging/logger';
import type {
  ActivateDeviceRequest,
  ApiClient,
  ApiCredentials,
  DeviceActivation,
  RosterDownload,
  TagLookupRequest,
  TagLookupResult,
} from './ApiClient';
import {
  ContractError,
  createApiErrorForOutcome,
  NetworkError,
  RequestCancelledError,
  resolveHttpFailureOutcome,
  resolveLookupForbiddenRecheck,
  type ApiEndpointName,
  type HttpFailureOutcomeForEndpoint,
  type HttpFailureOutcomeWithoutRecheck,
} from './errors';
import {
  activateResponseSchema,
  API_PATHS,
  buildActivateRequestWireBody,
  buildLookupRequestWireBody,
  lookupResponseSchema,
  parseApiErrorBody,
  rosterResponseSchema,
} from './schemas';

// The status-only roster request that decides a lookup 403 (see resolveLookupForbiddenRecheck).
// Its own short budget keeps a 403 scan to lookup + re-check (2 s + 3 s) at worst.
export const LOOKUP_FORBIDDEN_RECHECK_TIMEOUT_IN_MILLISECONDS = 3_000;

export type TimeoutBudgetName = ApiEndpointName | 'lookupForbiddenRecheck';

// Plan Decisions "Timeouts" / "Sync": lookup 2 s (then the offline roster), activate 10 s,
// roster 15 s. The timeout covers the whole exchange, including reading the body.
export const DEFAULT_TIMEOUT_IN_MILLISECONDS_BY_ENDPOINT: Readonly<
  Record<TimeoutBudgetName, number>
> = {
  lookup: 2_000,
  activate: 10_000,
  roster: 15_000,
  lookupForbiddenRecheck: LOOKUP_FORBIDDEN_RECHECK_TIMEOUT_IN_MILLISECONDS,
};

// An origin with an optional path prefix, without query, fragment or trailing slash. Checked with
// a pattern because React Native's URL polyfill does not implement the URL getters.
const API_BASE_URL_PATTERN = /^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i;

export interface HttpApiClientOptions {
  // e.g. https://tags.example.com. The client appends the contract paths (/api/v1/...).
  apiBaseUrl: string;
  fetchImplementation?: typeof fetch;
  timeoutInMillisecondsByEndpoint?: Partial<Record<TimeoutBudgetName, number>>;
}

interface HttpRequestDescription {
  endpointName: ApiEndpointName;
  method: 'GET' | 'POST';
  wireBody?: object;
  authenticationToken?: string;
  signal?: AbortSignal;
  // Overrides the endpoint's default budget for this one request.
  timeoutInMilliseconds?: number;
  // false: resolve as soon as the status is known and abort the request instead of downloading
  // the body (responseText is then ''). Defaults to true.
  readBody?: boolean;
}

interface HttpExchangeResult {
  httpStatus: number;
  responseText: string;
}

const RESPONSE_BODY_IS_NOT_JSON = Symbol('response body is not JSON');

function parseJsonResponseText(responseText: string): unknown {
  if (responseText.trim() === '') return undefined;
  try {
    return JSON.parse(responseText) as unknown;
  } catch {
    return RESPONSE_BODY_IS_NOT_JSON;
  }
}

function isSuccessStatus(httpStatus: number): boolean {
  return httpStatus >= 200 && httpStatus < 300;
}

export function normalizeApiBaseUrl(rawApiBaseUrl: string): string {
  const trimmedApiBaseUrl = rawApiBaseUrl.trim().replace(/\/+$/, '');
  if (!API_BASE_URL_PATTERN.test(trimmedApiBaseUrl)) {
    throw new Error(
      'The API base URL must be an http(s) origin with an optional path, without query or fragment (e.g. https://tags.example.com).',
    );
  }
  return trimmedApiBaseUrl;
}

export class HttpApiClient implements ApiClient {
  private readonly apiBaseUrl: string;
  private readonly fetchImplementation: typeof fetch;
  private readonly timeoutInMillisecondsByEndpoint: Readonly<Record<TimeoutBudgetName, number>>;

  constructor(options: HttpApiClientOptions) {
    this.apiBaseUrl = normalizeApiBaseUrl(options.apiBaseUrl);
    this.fetchImplementation = options.fetchImplementation ?? ((...args) => fetch(...args));
    this.timeoutInMillisecondsByEndpoint = {
      ...DEFAULT_TIMEOUT_IN_MILLISECONDS_BY_ENDPOINT,
      ...options.timeoutInMillisecondsByEndpoint,
    };
  }

  async activateDevice(
    request: ActivateDeviceRequest,
    signal?: AbortSignal,
  ): Promise<DeviceActivation> {
    const exchangeResult = await this.exchange({
      endpointName: 'activate',
      method: 'POST',
      wireBody: buildActivateRequestWireBody(request),
      signal,
    });
    return this.parseResponse(
      'activate',
      exchangeResult,
      resolveHttpFailureOutcomeOrSuccess('activate', exchangeResult),
      activateResponseSchema,
    );
  }

  async lookupTag(
    request: TagLookupRequest,
    credentials: ApiCredentials,
    signal?: AbortSignal,
  ): Promise<TagLookupResult> {
    const exchangeResult = await this.exchange({
      endpointName: 'lookup',
      method: 'POST',
      wireBody: buildLookupRequestWireBody(request),
      authenticationToken: credentials.authenticationToken,
      signal,
    });
    const outcome = resolveHttpFailureOutcomeOrSuccess('lookup', exchangeResult);
    if (outcome === 'recheck_device_access') {
      throw await this.recheckDeviceAccessAfterLookupForbidden(credentials, signal);
    }
    return this.parseResponse('lookup', exchangeResult, outcome, lookupResponseSchema);
  }

  async downloadRoster(credentials: ApiCredentials, signal?: AbortSignal): Promise<RosterDownload> {
    const exchangeResult = await this.exchange({
      endpointName: 'roster',
      method: 'GET',
      authenticationToken: credentials.authenticationToken,
      signal,
    });
    return this.parseResponse(
      'roster',
      exchangeResult,
      resolveHttpFailureOutcomeOrSuccess('roster', exchangeResult),
      rosterResponseSchema,
    );
  }

  // A lookup 403 alone is ambiguous (revoked device vs. a tag we may not see), so the roster
  // endpoint's status decides whether to wipe. See resolveLookupForbiddenRecheck. Only the
  // status is needed, so the roster body (every rider's details) is never downloaded.
  private async recheckDeviceAccessAfterLookupForbidden(
    credentials: ApiCredentials,
    signal: AbortSignal | undefined,
  ): Promise<Error> {
    let recheckResult: { httpStatus: number } | 'request_failed';
    try {
      const recheckExchange = await this.exchange({
        endpointName: 'roster',
        method: 'GET',
        authenticationToken: credentials.authenticationToken,
        signal,
        timeoutInMilliseconds: this.timeoutInMillisecondsByEndpoint.lookupForbiddenRecheck,
        readBody: false,
      });
      recheckResult = { httpStatus: recheckExchange.httpStatus };
    } catch (error) {
      if (error instanceof RequestCancelledError) return error;
      recheckResult = 'request_failed';
    }
    const recheckError = resolveLookupForbiddenRecheck(recheckResult);
    logger.warn('api.lookup_forbidden_rechecked', {
      recheckHttpStatus:
        recheckResult === 'request_failed' ? 'request_failed' : recheckResult.httpStatus,
      resolvedAs: recheckError.code,
    });
    return recheckError;
  }

  private parseResponse<ParsedResponse>(
    endpointName: ApiEndpointName,
    exchangeResult: HttpExchangeResult,
    outcome: HttpFailureOutcomeWithoutRecheck | 'success',
    responseSchema: ZodType<ParsedResponse>,
  ): ParsedResponse {
    if (outcome !== 'success') {
      throw createApiErrorForOutcome(endpointName, outcome, exchangeResult.httpStatus);
    }
    const responseBody = parseJsonResponseText(exchangeResult.responseText);
    const httpStatus = exchangeResult.httpStatus;
    if (responseBody === RESPONSE_BODY_IS_NOT_JSON) {
      throw this.reportContractError(
        new ContractError(endpointName, 'invalid_json', { httpStatus }),
      );
    }
    const parsedResponse = responseSchema.safeParse(responseBody);
    if (!parsedResponse.success) {
      throw this.reportContractError(
        new ContractError(endpointName, 'schema_mismatch', {
          httpStatus,
          issues: parsedResponse.error.issues,
        }),
      );
    }
    return parsedResponse.data;
  }

  // Contract drift is a backend change we need to notice; the logger keeps field paths only.
  private reportContractError(contractError: ContractError): ContractError {
    logger.error('api.contract_error', { endpoint: contractError.endpointName, contractError });
    return contractError;
  }

  // One request with its own AbortController, aborted by the timeout or the caller's signal. The
  // race guarantees the timeout even if a fetch implementation ignores the abort signal.
  private async exchange(requestDescription: HttpRequestDescription): Promise<HttpExchangeResult> {
    const { endpointName, signal: callerSignal, timeoutInMilliseconds } = requestDescription;
    if (callerSignal?.aborted) throw new RequestCancelledError(endpointName);

    const requestAbortController = new AbortController();
    let didTimeOut = false;
    let rejectWhenAborted: (reason: unknown) => void = () => undefined;
    const abortedPromise = new Promise<never>((_resolve, reject) => {
      rejectWhenAborted = reject;
    });
    const abortRequest = () => {
      requestAbortController.abort();
      rejectWhenAborted(new Error('request aborted'));
    };
    const timeoutHandle = setTimeout(() => {
      didTimeOut = true;
      abortRequest();
    }, timeoutInMilliseconds ?? this.timeoutInMillisecondsByEndpoint[endpointName]);
    callerSignal?.addEventListener('abort', abortRequest);

    try {
      return await Promise.race([
        this.fetchAndReadText(requestDescription, requestAbortController),
        abortedPromise,
      ]);
    } catch (error) {
      if (callerSignal?.aborted) throw new RequestCancelledError(endpointName);
      if (didTimeOut) throw new NetworkError(endpointName, 'timeout', { cause: error });
      throw new NetworkError(endpointName, 'connection_failed', { cause: error });
    } finally {
      clearTimeout(timeoutHandle);
      callerSignal?.removeEventListener('abort', abortRequest);
    }
  }

  private async fetchAndReadText(
    requestDescription: HttpRequestDescription,
    requestAbortController: AbortController,
  ): Promise<HttpExchangeResult> {
    const {
      endpointName,
      method,
      wireBody,
      authenticationToken,
      readBody = true,
    } = requestDescription;
    const requestHeaders: Record<string, string> = { Accept: 'application/json' };
    if (wireBody !== undefined) requestHeaders['Content-Type'] = 'application/json';
    if (authenticationToken !== undefined) {
      requestHeaders.Authorization = `Bearer ${authenticationToken}`;
    }
    const response = await this.fetchImplementation(
      `${this.apiBaseUrl}${API_PATHS[endpointName]}`,
      {
        method,
        headers: requestHeaders,
        body: wireBody === undefined ? undefined : JSON.stringify(wireBody),
        signal: requestAbortController.signal,
        // Never follow a redirect: it could carry the Authorization header to another origin.
        redirect: 'error',
      },
    );
    if (!readBody) {
      requestAbortController.abort();
      return { httpStatus: response.status, responseText: '' };
    }
    return { httpStatus: response.status, responseText: await response.text() };
  }
}

function resolveHttpFailureOutcomeOrSuccess<EndpointName extends ApiEndpointName>(
  endpointName: EndpointName,
  exchangeResult: HttpExchangeResult,
): HttpFailureOutcomeForEndpoint<EndpointName> | 'success' {
  if (isSuccessStatus(exchangeResult.httpStatus)) return 'success';
  const errorBody = parseJsonResponseText(exchangeResult.responseText);
  // An empty body counts as not JSON: it cannot be the JSON error Laravel sends.
  const responseBodyIsJson = errorBody !== undefined && errorBody !== RESPONSE_BODY_IS_NOT_JSON;
  return resolveHttpFailureOutcome(endpointName, {
    httpStatus: exchangeResult.httpStatus,
    responseBodyIsJson,
    errorBody: responseBodyIsJson ? parseApiErrorBody(errorBody) : undefined,
  });
}
