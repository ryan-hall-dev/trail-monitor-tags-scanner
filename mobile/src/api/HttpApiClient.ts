// The real ApiClient: fetch + per-request AbortController + timeout + zod-validated responses.
// HTTP failures go through the single mapping table in ./errors.
import type { ZodType } from 'zod';

import { logger } from '../logging/logger';
import type {
  ActivateDeviceRequest,
  ApiClient,
  ApiCredentials,
  DeviceActivation,
  ReportTagRequest,
  ReportTagResult,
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
  type ApiEndpointName,
} from './errors';
import {
  activateResponseSchema,
  API_PATHS,
  buildActivateRequestWireBody,
  buildLookupRequestWireBody,
  buildReportTagRequestWireBody,
  lookupResponseSchema,
  reportTagResponseSchema,
  rosterResponseSchema,
} from './schemas';

// Plan Decisions "Timeouts" / "Sync": lookup 2 s (then the offline roster), activate 10 s,
// roster 15 s, report 10 s (a timed-out report is ambiguous and never retried automatically).
// The timeout covers the whole exchange, including reading the body.
export const DEFAULT_TIMEOUT_IN_MILLISECONDS_BY_ENDPOINT: Readonly<
  Record<ApiEndpointName, number>
> = {
  lookup: 2_000,
  activate: 10_000,
  roster: 15_000,
  reportTag: 10_000,
};

// An origin with an optional path prefix, without query, fragment or trailing slash. Checked with
// a pattern because React Native's URL polyfill does not implement the URL getters.
const API_BASE_URL_PATTERN = /^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i;

export interface HttpApiClientOptions {
  // e.g. https://tags.example.com. The client appends the contract paths (/api/v1/...).
  apiBaseUrl: string;
  fetchImplementation?: typeof fetch;
  timeoutInMillisecondsByEndpoint?: Partial<Record<ApiEndpointName, number>>;
}

interface HttpRequestDescription {
  endpointName: ApiEndpointName;
  method: 'GET' | 'POST';
  wireBody?: object;
  authenticationToken?: string;
  signal?: AbortSignal;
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
  private readonly timeoutInMillisecondsByEndpoint: Readonly<Record<ApiEndpointName, number>>;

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
    return this.parseResponse('activate', exchangeResult, activateResponseSchema);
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
    return this.parseResponse('lookup', exchangeResult, lookupResponseSchema);
  }

  async downloadRoster(credentials: ApiCredentials, signal?: AbortSignal): Promise<RosterDownload> {
    const exchangeResult = await this.exchange({
      endpointName: 'roster',
      method: 'GET',
      authenticationToken: credentials.authenticationToken,
      signal,
    });
    return this.parseResponse('roster', exchangeResult, rosterResponseSchema);
  }

  // No retry: a timed-out POST is ambiguous, so the caller retries by user action (a repeat is safe).
  async reportTag(
    request: ReportTagRequest,
    credentials: ApiCredentials,
    signal?: AbortSignal,
  ): Promise<ReportTagResult> {
    const exchangeResult = await this.exchange({
      endpointName: 'reportTag',
      method: 'POST',
      wireBody: buildReportTagRequestWireBody(request),
      authenticationToken: credentials.authenticationToken,
      signal,
    });
    return this.parseResponse('reportTag', exchangeResult, reportTagResponseSchema);
  }

  private parseResponse<ParsedResponse>(
    endpointName: ApiEndpointName,
    exchangeResult: HttpExchangeResult,
    responseSchema: ZodType<ParsedResponse>,
  ): ParsedResponse {
    // Failure bodies are never read: the status alone decides (they carry nothing the app needs).
    if (!isSuccessStatus(exchangeResult.httpStatus)) {
      const outcome = resolveHttpFailureOutcome(endpointName, exchangeResult.httpStatus);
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
    const { endpointName, signal: callerSignal } = requestDescription;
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
    }, this.timeoutInMillisecondsByEndpoint[endpointName]);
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
    const { endpointName, method, wireBody, authenticationToken } = requestDescription;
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
    return { httpStatus: response.status, responseText: await response.text() };
  }
}
