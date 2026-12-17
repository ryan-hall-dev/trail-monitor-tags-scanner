import type { ApiCredentials } from '../../src/api/ApiClient';
import {
  ActivationCodeExpiredError,
  ActivationCodeRejectedError,
  ContractError,
  DeviceRevokedError,
  NetworkError,
  RequestCancelledError,
  TagNotFoundError,
} from '../../src/api/errors';
import {
  DEFAULT_TIMEOUT_IN_MILLISECONDS_BY_ENDPOINT,
  HttpApiClient,
  LOOKUP_FORBIDDEN_RECHECK_TIMEOUT_IN_MILLISECONDS,
  normalizeApiBaseUrl,
} from '../../src/api/HttpApiClient';

const API_BASE_URL = 'https://tags.example.test';
const QR_ID = 'ab'.repeat(32);
// Low-entropy synthetic bearer value, built at runtime.
const syntheticBearerValue = ['test', 'bearer', 'value'].join('-');
const credentials: ApiCredentials = { authenticationToken: syntheticBearerValue };

interface RecordedRequest {
  url: string;
  method: string | undefined;
  headers: Record<string, string>;
  body: string | undefined;
  signal: AbortSignal | undefined;
  redirect: RequestRedirect | undefined;
}

type Responder = (recordedRequest: RecordedRequest) => Promise<Response> | Response;

function jsonResponse(httpStatus: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: httpStatus,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createRecordingFetch(...responders: Responder[]) {
  const recordedRequests: RecordedRequest[] = [];
  const fetchImplementation = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const recordedRequest: RecordedRequest = {
      url: String(input),
      method: init?.method,
      headers: { ...(init?.headers as Record<string, string>) },
      body: init?.body as string | undefined,
      signal: init?.signal ?? undefined,
      redirect: init?.redirect,
    };
    recordedRequests.push(recordedRequest);
    const responder = responders[recordedRequests.length - 1];
    if (responder === undefined) throw new Error('Unexpected extra request.');
    return responder(recordedRequest);
  });
  return { fetchImplementation: fetchImplementation as unknown as typeof fetch, recordedRequests };
}

function createClient(...responders: Responder[]) {
  return createClientWithOptions({}, ...responders);
}

function createClientWithOptions(
  options: Omit<ConstructorParameters<typeof HttpApiClient>[0], 'apiBaseUrl'>,
  ...responders: Responder[]
) {
  const recordingFetch = createRecordingFetch(...responders);
  const client = new HttpApiClient({
    apiBaseUrl: API_BASE_URL,
    fetchImplementation: recordingFetch.fetchImplementation,
    ...options,
  });
  return { client, recordedRequests: recordingFetch.recordedRequests };
}

// A response whose body must never be read: reading it fails the test.
function statusOnlyResponse(httpStatus: number) {
  const readBody = jest.fn(() => {
    throw new Error('The body must not be read.');
  });
  const response = {
    status: httpStatus,
    text: readBody,
    json: readBody,
    arrayBuffer: readBody,
    blob: readBody,
  } as unknown as Response;
  return { response, readBody };
}

const validLookupWireBody = {
  tag_status: 'valid',
  rider_name: 'Test Rider',
  club_name: 'Test Club',
  ice_name: 'Test Contact',
  ice_phone: '+44 7700 900000',
};

const validRosterWireBody = {
  valid_until: '2026-12-16T10:00:00.000000Z',
  riders: [{ qr_id_hash: 'CD'.repeat(32), ...validLookupWireBody }],
};

const neverSettles = () => new Promise<Response>(() => undefined);

describe('HttpApiClient requests', () => {
  it('activates with exactly the contract fields and no Authorization header', async () => {
    const { client, recordedRequests } = createClient(() =>
      jsonResponse(201, { scanner_uuid: 'uuid-1', authentication_token: syntheticBearerValue }),
    );

    const deviceActivation = await client.activateDevice({
      activationCode: 'ABC-123',
      deviceName: 'Marshal iPhone',
      platform: 'ios',
    });

    expect(deviceActivation).toEqual({
      scannerUuid: 'uuid-1',
      authenticationToken: syntheticBearerValue,
    });
    expect(recordedRequests).toHaveLength(1);
    expect(recordedRequests[0].url).toBe(`${API_BASE_URL}/api/v1/scanner/activate`);
    expect(recordedRequests[0].method).toBe('POST');
    expect(recordedRequests[0].headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(recordedRequests[0].body ?? '')).toStrictEqual({
      activation_code: 'ABC-123',
      device_name: 'Marshal iPhone',
      platform: 'ios',
    });
  });

  it('looks up a tag with only qr_id and the bearer header (no scanner UUID header)', async () => {
    const { client, recordedRequests } = createClient(() => jsonResponse(200, validLookupWireBody));

    const tagLookupResult = await client.lookupTag({ qrId: QR_ID }, {
      ...credentials,
      scannerUuid: 'must-not-be-sent',
    } as ApiCredentials);

    expect(tagLookupResult).toEqual({
      tagStatus: 'valid',
      riderName: 'Test Rider',
      clubName: 'Test Club',
      emergencyContact: { name: 'Test Contact', phone: '+44 7700 900000' },
    });
    expect(recordedRequests[0].url).toBe(`${API_BASE_URL}/api/v1/tags/lookup`);
    expect(recordedRequests[0].method).toBe('POST');
    expect(recordedRequests[0].headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${syntheticBearerValue}`,
    });
    expect(JSON.parse(recordedRequests[0].body ?? '')).toStrictEqual({ qr_id: QR_ID });
  });

  it('keeps unrecognised tag statuses and omits an incomplete emergency contact', async () => {
    const { client } = createClient(() =>
      jsonResponse(200, { ...validLookupWireBody, tag_status: 'cancelled', ice_phone: null }),
    );

    const tagLookupResult = await client.lookupTag({ qrId: QR_ID }, credentials);

    expect(tagLookupResult).toEqual({
      tagStatus: 'cancelled',
      riderName: 'Test Rider',
      clubName: 'Test Club',
    });
  });

  it('downloads the roster with GET, no body and the bearer header, mapped to camelCase', async () => {
    const { client, recordedRequests } = createClient(() => jsonResponse(200, validRosterWireBody));

    const rosterDownload = await client.downloadRoster(credentials);

    expect(rosterDownload).toEqual({
      validUntil: '2026-12-16T10:00:00.000000Z',
      entries: [
        {
          qrIdHash: 'cd'.repeat(32),
          riderName: 'Test Rider',
          clubName: 'Test Club',
          tagStatus: 'valid',
          emergencyContact: { name: 'Test Contact', phone: '+44 7700 900000' },
        },
      ],
    });
    expect(recordedRequests[0].url).toBe(`${API_BASE_URL}/api/v1/scanner/roster`);
    expect(recordedRequests[0].method).toBe('GET');
    expect(recordedRequests[0].body).toBeUndefined();
    expect(recordedRequests[0].headers).toEqual({
      Accept: 'application/json',
      Authorization: `Bearer ${syntheticBearerValue}`,
    });
  });

  it('refuses redirects on every endpoint so the Authorization header never leaves the origin', async () => {
    const { client, recordedRequests } = createClient(
      () =>
        jsonResponse(201, { scanner_uuid: 'uuid-1', authentication_token: syntheticBearerValue }),
      () => jsonResponse(200, validLookupWireBody),
      () => jsonResponse(200, validRosterWireBody),
      () => jsonResponse(403, {}),
      () => jsonResponse(200, {}),
    );

    await client.activateDevice({ activationCode: 'A', deviceName: 'iPhone', platform: 'ios' });
    await client.lookupTag({ qrId: QR_ID }, credentials);
    await client.downloadRoster(credentials);
    await client.lookupTag({ qrId: QR_ID }, credentials).catch(() => undefined);

    expect(recordedRequests).toHaveLength(5);
    expect(recordedRequests.map((recordedRequest) => recordedRequest.redirect)).toEqual(
      Array(5).fill('error'),
    );
  });
});

describe('normalizeApiBaseUrl', () => {
  it.each([
    ['https://tags.example.test/', 'https://tags.example.test'],
    ['  https://tags.example.test/prefix//  ', 'https://tags.example.test/prefix'],
    ['http://192.168.1.20:8000', 'http://192.168.1.20:8000'],
  ])('normalizes %p to %p', (rawApiBaseUrl, expectedApiBaseUrl) => {
    expect(normalizeApiBaseUrl(rawApiBaseUrl)).toBe(expectedApiBaseUrl);
  });

  it.each(['', 'tags.example.test', 'ftp://tags.example.test', 'https://x.test/?a=1', 'https://'])(
    'rejects %p',
    (rawApiBaseUrl) => {
      expect(() => normalizeApiBaseUrl(rawApiBaseUrl)).toThrow(/API base URL/);
    },
  );
});

describe('HttpApiClient timeouts and cancellation', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    ['lookup', 2_000],
    ['activate', 10_000],
    ['roster', 15_000],
  ] as const)('times out %s after %i ms with NetworkError(timeout)', async (endpoint, timeout) => {
    jest.useFakeTimers();
    const { client, recordedRequests } = createClient(neverSettles);
    const pendingRequest = {
      lookup: () => client.lookupTag({ qrId: QR_ID }, credentials),
      activate: () =>
        client.activateDevice({ activationCode: 'A', deviceName: 'iPhone', platform: 'ios' }),
      roster: () => client.downloadRoster(credentials),
    }[endpoint]();
    const settledOutcome = pendingRequest.then(
      () => 'resolved',
      (error: unknown) => error,
    );

    await jest.advanceTimersByTimeAsync(timeout - 1);
    expect(recordedRequests[0].signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);

    const error = await settledOutcome;
    expect(error).toBeInstanceOf(NetworkError);
    expect((error as NetworkError).failureKind).toBe('timeout');
    expect(recordedRequests[0].signal?.aborted).toBe(true);
  });

  it('times out while the response body is still being read', async () => {
    const recordingFetch = createRecordingFetch(
      () => ({ status: 200, text: () => new Promise<string>(() => undefined) }) as Response,
    );
    const client = new HttpApiClient({
      apiBaseUrl: API_BASE_URL,
      fetchImplementation: recordingFetch.fetchImplementation,
      timeoutInMillisecondsByEndpoint: { lookup: 20 },
    });

    await expect(client.lookupTag({ qrId: QR_ID }, credentials)).rejects.toMatchObject({
      name: 'NetworkError',
      failureKind: 'timeout',
    });
  });

  it('maps a fetch rejection to NetworkError(connection_failed)', async () => {
    const { client } = createClient(() => Promise.reject(new TypeError('Network request failed')));

    await expect(client.downloadRoster(credentials)).rejects.toMatchObject({
      name: 'NetworkError',
      failureKind: 'connection_failed',
    });
  });

  it('rejects with RequestCancelledError when the caller aborts mid-request', async () => {
    const { client, recordedRequests } = createClient(neverSettles);
    const callerAbortController = new AbortController();

    const pendingRequest = client.downloadRoster(credentials, callerAbortController.signal);
    callerAbortController.abort();

    await expect(pendingRequest).rejects.toBeInstanceOf(RequestCancelledError);
    expect(recordedRequests[0].signal?.aborted).toBe(true);
  });

  it('does not send anything when the caller signal is already aborted', async () => {
    const { client, recordedRequests } = createClient(neverSettles);
    const callerAbortController = new AbortController();
    callerAbortController.abort();

    await expect(
      client.lookupTag({ qrId: QR_ID }, credentials, callerAbortController.signal),
    ).rejects.toBeInstanceOf(RequestCancelledError);
    expect(recordedRequests).toHaveLength(0);
  });
});

describe('HttpApiClient error mapping (ASSUMED table)', () => {
  const activate = (client: HttpApiClient) =>
    client.activateDevice({ activationCode: 'ABC', deviceName: 'iPhone', platform: 'ios' });
  const lookup = (client: HttpApiClient) => client.lookupTag({ qrId: QR_ID }, credentials);
  const roster = (client: HttpApiClient) => client.downloadRoster(credentials);

  it.each([
    ['activate', activate, 401, undefined, ActivationCodeRejectedError],
    ['activate', activate, 403, undefined, ActivationCodeRejectedError],
    ['activate', activate, 404, undefined, ActivationCodeRejectedError],
    ['activate', activate, 404, '<html>Tunnel not found</html>', ContractError],
    ['activate', activate, 404, '', ContractError],
    [
      'activate',
      activate,
      422,
      { message: 'The given data was invalid.' },
      ActivationCodeRejectedError,
    ],
    ['activate', activate, 410, undefined, ActivationCodeExpiredError],
    [
      'activate',
      activate,
      422,
      { message: 'The activation code has expired.' },
      ActivationCodeExpiredError,
    ],
    ['activate', activate, 403, { code: 'activation_code_expired' }, ActivationCodeExpiredError],
    ['activate', activate, 401, { error: 'activation_code_expired' }, ActivationCodeExpiredError],
    ['activate', activate, 400, undefined, ContractError],
    ['activate', activate, 429, undefined, NetworkError],
    ['activate', activate, 500, undefined, NetworkError],
    ['lookup', lookup, 401, undefined, DeviceRevokedError],
    ['lookup', lookup, 404, { message: 'Not found.' }, TagNotFoundError],
    ['lookup', lookup, 408, undefined, NetworkError],
    ['lookup', lookup, 429, undefined, NetworkError],
    ['lookup', lookup, 500, undefined, NetworkError],
    ['lookup', lookup, 503, '<html>maintenance</html>', NetworkError],
    ['lookup', lookup, 418, undefined, ContractError],
    ['roster', roster, 401, undefined, DeviceRevokedError],
    ['roster', roster, 403, undefined, DeviceRevokedError],
    ['roster', roster, 404, undefined, ContractError],
    ['roster', roster, 502, undefined, NetworkError],
  ] as const)(
    '%s HTTP %i (body %j) rejects with %p',
    async (_endpoint, callEndpoint, httpStatus, errorBody, expectedErrorClass) => {
      const { client } = createClient(() =>
        typeof errorBody === 'string'
          ? new Response(errorBody, { status: httpStatus })
          : jsonResponse(httpStatus, errorBody ?? {}),
      );

      const error = await callEndpoint(client).catch((caughtError: unknown) => caughtError);

      expect(error).toBeInstanceOf(expectedErrorClass);
      expect((error as { httpStatus?: number }).httpStatus).toBe(httpStatus);
    },
  );

  it.each([401, 403, 404, 410, 422])(
    'never turns an activation HTTP %i into a wipe (DeviceRevokedError)',
    async (httpStatus) => {
      const { client } = createClient(() => jsonResponse(httpStatus, {}));

      const error = await activate(client).catch((caughtError: unknown) => caughtError);

      expect(error).not.toBeInstanceOf(DeviceRevokedError);
      expect(
        error instanceof ActivationCodeRejectedError || error instanceof ActivationCodeExpiredError,
      ).toBe(true);
    },
  );

  describe('lookup 403 re-check via GET /scanner/roster', () => {
    it.each([401, 403])(
      'wipes (DeviceRevokedError) when the roster re-check returns %i',
      async (recheckStatus) => {
        const { client, recordedRequests } = createClient(
          () => jsonResponse(403, {}),
          () => jsonResponse(recheckStatus, {}),
        );

        await expect(lookup(client)).rejects.toBeInstanceOf(DeviceRevokedError);
        expect(recordedRequests).toHaveLength(2);
        expect(recordedRequests[1].url).toBe(`${API_BASE_URL}/api/v1/scanner/roster`);
        expect(recordedRequests[1].method).toBe('GET');
        expect(recordedRequests[1].headers.Authorization).toBe(`Bearer ${syntheticBearerValue}`);
      },
    );

    it.each([
      ['a successful roster', () => jsonResponse(200, validRosterWireBody)],
      ['a 500 roster', () => jsonResponse(500, {})],
      ['a 404 roster', () => jsonResponse(404, {})],
      ['a failed connection', () => Promise.reject(new TypeError('Network request failed'))],
    ])('treats the tag as unknown (TagNotFoundError) after %s', async (_description, responder) => {
      const { client, recordedRequests } = createClient(() => jsonResponse(403, {}), responder);

      const error = await lookup(client).catch((caughtError: unknown) => caughtError);

      expect(error).toBeInstanceOf(TagNotFoundError);
      expect(error).not.toBeInstanceOf(DeviceRevokedError);
      expect(recordedRequests).toHaveLength(2);
    });

    it.each([
      [403, DeviceRevokedError],
      [401, DeviceRevokedError],
      [200, TagNotFoundError],
    ] as const)(
      'resolves a re-check HTTP %i from the status alone, aborting instead of reading the body',
      async (recheckStatus, expectedErrorClass) => {
        const { response, readBody } = statusOnlyResponse(recheckStatus);
        const { client, recordedRequests } = createClient(
          () => jsonResponse(403, {}),
          () => response,
        );

        await expect(lookup(client)).rejects.toBeInstanceOf(expectedErrorClass);
        expect(readBody).not.toHaveBeenCalled();
        expect(recordedRequests[1].signal?.aborted).toBe(true);
      },
    );

    describe('re-check timeout budget', () => {
      afterEach(() => {
        jest.useRealTimers();
      });

      function settle(pendingLookup: Promise<unknown>) {
        const settledState: { error?: unknown; isSettled: boolean } = { isSettled: false };
        pendingLookup.then(
          () => {
            settledState.isSettled = true;
          },
          (error: unknown) => {
            settledState.error = error;
            settledState.isSettled = true;
          },
        );
        return settledState;
      }

      it('gives up on the re-check at exactly 3000 ms and fails safe as TagNotFoundError', async () => {
        jest.useFakeTimers();
        const { client, recordedRequests } = createClient(
          () => jsonResponse(403, {}),
          neverSettles,
        );

        const settledState = settle(lookup(client));
        await jest.advanceTimersByTimeAsync(LOOKUP_FORBIDDEN_RECHECK_TIMEOUT_IN_MILLISECONDS - 1);
        expect(settledState.isSettled).toBe(false);
        expect(recordedRequests[1].signal?.aborted).toBe(false);

        await jest.advanceTimersByTimeAsync(1);
        expect(settledState.isSettled).toBe(true);
        expect(settledState.error).toBeInstanceOf(TagNotFoundError);
        expect(settledState.error).not.toBeInstanceOf(DeviceRevokedError);
        expect(recordedRequests[1].signal?.aborted).toBe(true);
      });

      it('takes the re-check budget from timeoutInMillisecondsByEndpoint.lookupForbiddenRecheck', async () => {
        jest.useFakeTimers();
        const { client } = createClientWithOptions(
          { timeoutInMillisecondsByEndpoint: { lookupForbiddenRecheck: 50, roster: 10 } },
          () => jsonResponse(403, {}),
          neverSettles,
        );

        const settledState = settle(lookup(client));
        await jest.advanceTimersByTimeAsync(49);
        expect(settledState.isSettled).toBe(false);
        await jest.advanceTimersByTimeAsync(1);
        expect(settledState.error).toBeInstanceOf(TagNotFoundError);
      });

      it('bounds a 403 scan by the lookup budget plus the re-check budget (5000 ms)', async () => {
        jest.useFakeTimers();
        const lookupBudget = DEFAULT_TIMEOUT_IN_MILLISECONDS_BY_ENDPOINT.lookup;
        const worstCaseTotal = lookupBudget + LOOKUP_FORBIDDEN_RECHECK_TIMEOUT_IN_MILLISECONDS;
        expect(worstCaseTotal).toBe(5_000);
        const { client } = createClient(
          () =>
            new Promise<Response>((resolve) => {
              setTimeout(() => resolve(jsonResponse(403, {})), lookupBudget - 1);
            }),
          neverSettles,
        );

        const settledState = settle(lookup(client));
        await jest.advanceTimersByTimeAsync(worstCaseTotal - 2);
        expect(settledState.isSettled).toBe(false);
        await jest.advanceTimersByTimeAsync(1);
        expect(settledState.isSettled).toBe(true);
        expect(settledState.error).toBeInstanceOf(TagNotFoundError);
      });
    });

    it('propagates a caller abort during the re-check as RequestCancelledError', async () => {
      const callerAbortController = new AbortController();
      const { client } = createClient(
        () => jsonResponse(403, {}),
        () => {
          callerAbortController.abort();
          return neverSettles();
        },
      );

      await expect(
        client.lookupTag({ qrId: QR_ID }, credentials, callerAbortController.signal),
      ).rejects.toBeInstanceOf(RequestCancelledError);
    });
  });
});

describe('HttpApiClient contract errors', () => {
  it('rejects a success response that is not JSON', async () => {
    const { client } = createClient(() => new Response('<html>login</html>', { status: 200 }));

    await expect(client.lookupTag({ qrId: QR_ID }, credentials)).rejects.toMatchObject({
      name: 'ContractError',
      problem: 'invalid_json',
    });
  });

  it('rejects an empty success body', async () => {
    const { client } = createClient(() => new Response('', { status: 200 }));

    await expect(client.downloadRoster(credentials)).rejects.toMatchObject({
      name: 'ContractError',
      problem: 'schema_mismatch',
    });
  });

  it('reports schema field paths but never response values', async () => {
    const { client } = createClient(() =>
      jsonResponse(200, { ...validLookupWireBody, rider_name: undefined, club_name: 42 }),
    );

    const error = (await client
      .lookupTag({ qrId: QR_ID }, credentials)
      .catch((caughtError: unknown) => caughtError)) as ContractError;

    expect(error).toBeInstanceOf(ContractError);
    expect(error.problem).toBe('schema_mismatch');
    expect(error.issues.map((issue) => issue.path.join('.')).sort()).toEqual([
      'club_name',
      'rider_name',
    ]);
    expect(error.message).not.toContain('Test Contact');
  });

  it.each([
    ['a non-hex qr_id_hash', { riders: [{ ...validRosterWireBody.riders[0], qr_id_hash: 'zz' }] }],
    ['a non-ISO valid_until', { valid_until: '16/12/2026' }],
    ['a missing riders list', { riders: undefined }],
  ])('rejects a roster with %s', async (_description, rosterOverrides) => {
    const { client } = createClient(() =>
      jsonResponse(200, { ...validRosterWireBody, ...rosterOverrides }),
    );

    await expect(client.downloadRoster(credentials)).rejects.toBeInstanceOf(ContractError);
  });

  it('rejects an activation response without a scanner UUID', async () => {
    const { client } = createClient(() =>
      jsonResponse(200, { authentication_token: syntheticBearerValue }),
    );

    await expect(
      client.activateDevice({ activationCode: 'A', deviceName: 'iPhone', platform: 'ios' }),
    ).rejects.toBeInstanceOf(ContractError);
  });
});
