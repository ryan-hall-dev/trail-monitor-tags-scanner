import type { ApiCredentials } from '../../src/api/ApiClient';
import {
  ActivationCodeRejectedError,
  ActivationRateLimitedError,
  ClubInactiveError,
  ContractError,
  DeviceRevokedError,
  NetworkError,
  RequestCancelledError,
  TagConflictError,
  TagNotFoundError,
} from '../../src/api/errors';
import { HttpApiClient, normalizeApiBaseUrl } from '../../src/api/HttpApiClient';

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

const riderWireFields = {
  tag_status: 'valid',
  rider_name: 'Test Rider',
  club_name: 'Test Club',
  ice_name: 'Test Contact',
  ice_phone: '+44 7700 900000',
};
const validLookupWireBody = { data: riderWireFields };

const validActivateWireBody = {
  data: {
    scanner_uuid: 'uuid-1',
    authentication_token: syntheticBearerValue,
    token_type: 'Bearer',
    club_cluster: { id: 1, name: 'Test Cluster' },
    clubs: [{ id: 2, name: 'Test Club' }],
  },
};

const validRosterWireBody = {
  data: [{ qr_id_hash: 'CD'.repeat(32), ...riderWireFields }],
  meta: {
    club_cluster: { id: 1, name: 'Test Cluster' },
    clubs: [{ id: 2, name: 'Test Club' }],
    valid_until: '2026-12-16T10:00:00+00:00',
  },
};

const neverSettles = () => new Promise<Response>(() => undefined);

describe('HttpApiClient requests', () => {
  it('activates with exactly the contract fields and no Authorization header', async () => {
    const { client, recordedRequests } = createClient(() =>
      jsonResponse(201, validActivateWireBody),
    );

    const deviceActivation = await client.activateDevice({
      activationCode: 'ABC-123',
      deviceName: 'Marshal iPhone',
      platform: 'ios',
    });

    expect(deviceActivation).toEqual({
      scannerUuid: 'uuid-1',
      authenticationToken: syntheticBearerValue,
      clubName: 'Test Cluster',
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
      jsonResponse(200, { data: { ...riderWireFields, tag_status: 'cancelled', ice_phone: null } }),
    );

    const tagLookupResult = await client.lookupTag({ qrId: QR_ID }, credentials);

    expect(tagLookupResult).toEqual({
      tagStatus: 'cancelled',
      riderName: 'Test Rider',
      clubName: 'Test Club',
    });
  });

  it('carries a lookup reason and ignores result', async () => {
    const { client } = createClient(() =>
      jsonResponse(200, {
        data: {
          ...riderWireFields,
          tag_status: 'revoked',
          result: 'invalid',
          reason: 'tag_damaged',
        },
      }),
    );

    await expect(client.lookupTag({ qrId: QR_ID }, credentials)).resolves.toMatchObject({
      tagStatus: 'revoked',
      reason: 'tag_damaged',
    });
  });

  it('rejects a roster that only has the old meta.club_name', async () => {
    const { client } = createClient(() =>
      jsonResponse(200, {
        ...validRosterWireBody,
        meta: { club_name: 'Test Club', valid_until: '2026-12-16T10:00:00+00:00' },
      }),
    );

    await expect(client.downloadRoster(credentials)).rejects.toBeInstanceOf(ContractError);
  });

  it('downloads the roster with GET, no body and the bearer header, mapped to camelCase', async () => {
    const { client, recordedRequests } = createClient(() => jsonResponse(200, validRosterWireBody));

    const rosterDownload = await client.downloadRoster(credentials);

    expect(rosterDownload).toEqual({
      validUntil: '2026-12-16T10:00:00+00:00',
      clubName: 'Test Cluster',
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
      () => jsonResponse(201, validActivateWireBody),
      () => jsonResponse(200, validLookupWireBody),
      () => jsonResponse(200, validRosterWireBody),
    );

    await client.activateDevice({ activationCode: 'A', deviceName: 'iPhone', platform: 'ios' });
    await client.lookupTag({ qrId: QR_ID }, credentials);
    await client.downloadRoster(credentials);

    expect(recordedRequests).toHaveLength(3);
    expect(recordedRequests.map((recordedRequest) => recordedRequest.redirect)).toEqual(
      Array(3).fill('error'),
    );
  });
});

describe('HttpApiClient reportTag', () => {
  const reportRequest = { inventoryNumber: 'TM-00000001', reason: 'damaged' } as const;
  const reportedResponse = () =>
    jsonResponse(200, {
      data: {
        status: 'reported',
        inventory_number: 'TM-00000001',
        reason: 'tag_damaged',
        tag_status: 'revoked',
        rider_status: 'tag_damaged',
      },
    });

  it('posts exactly inventory_number and reason with the bearer header to the report path', async () => {
    const { client, recordedRequests } = createClient(reportedResponse);

    await expect(client.reportTag(reportRequest, credentials)).resolves.toEqual({
      status: 'reported',
    });

    expect(recordedRequests).toHaveLength(1);
    const [recordedRequest] = recordedRequests;
    expect(recordedRequest.url).toBe(`${API_BASE_URL}/api/v1/tags/report-damage`);
    expect(recordedRequest.method).toBe('POST');
    expect(recordedRequest.headers.Authorization).toBe(`Bearer ${syntheticBearerValue}`);
    expect(recordedRequest.headers['Content-Type']).toBe('application/json');
    expect(recordedRequest.redirect).toBe('error');
    expect(JSON.parse(recordedRequest.body ?? '')).toEqual({
      inventory_number: 'TM-00000001',
      reason: 'damaged',
    });
    expect(Object.keys(JSON.parse(recordedRequest.body ?? '') as object).sort()).toEqual([
      'inventory_number',
      'reason',
    ]);
  });

  it.each(['damaged', 'lost', 'stolen'] as const)(
    'sends the reason %s unchanged',
    async (reason) => {
      const { client, recordedRequests } = createClient(reportedResponse);

      await client.reportTag({ inventoryNumber: 'TM-00000001', reason }, credentials);

      expect((JSON.parse(recordedRequests[0].body ?? '') as { reason: string }).reason).toBe(
        reason,
      );
    },
  );

  it('returns already_reported for a repeat', async () => {
    const { client } = createClient(() =>
      jsonResponse(200, { data: { status: 'already_reported' } }),
    );

    await expect(client.reportTag(reportRequest, credentials)).resolves.toEqual({
      status: 'already_reported',
    });
  });

  it('rejects an unknown success status with a schema_mismatch ContractError', async () => {
    const { client } = createClient(() => jsonResponse(200, { data: { status: 'replaced' } }));

    const error = await client.reportTag(reportRequest, credentials).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ContractError);
    expect((error as ContractError).problem).toBe('schema_mismatch');
  });

  it.each([
    [401, DeviceRevokedError],
    [403, ClubInactiveError],
    [404, TagNotFoundError],
    [409, TagConflictError],
    [422, ContractError],
    [429, NetworkError],
    [500, NetworkError],
    [418, ContractError],
  ] as const)('maps HTTP %i to %p without reading the body', async (httpStatus, expectedClass) => {
    const { client, recordedRequests } = createClient(
      () =>
        new Response('{"reason":"tag_not_found","inventory_number":"TM-00000001"}', {
          status: httpStatus,
        }),
    );

    const error = await client.reportTag(reportRequest, credentials).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(expectedClass);
    expect((error as { httpStatus?: number }).httpStatus).toBe(httpStatus);
    expect((error as Error).message).not.toContain('TM-00000001');
    expect(recordedRequests).toHaveLength(1);
  });

  it('never retries a server error or a timeout', async () => {
    const { client, recordedRequests } = createClient(
      () => new Response('', { status: 503 }),
      () => reportedResponse(),
    );

    await expect(client.reportTag(reportRequest, credentials)).rejects.toBeInstanceOf(NetworkError);

    expect(recordedRequests).toHaveLength(1);
  });

  it('times out after 10 s with NetworkError(timeout) and does not retry', async () => {
    jest.useFakeTimers();
    try {
      const { client, recordedRequests } = createClient(neverSettles);
      const settledOutcome = client.reportTag(reportRequest, credentials).then(
        () => 'resolved',
        (e: unknown) => e,
      );

      await jest.advanceTimersByTimeAsync(9_999);
      expect(recordedRequests[0].signal?.aborted).toBe(false);
      await jest.advanceTimersByTimeAsync(1);

      const error = await settledOutcome;
      expect(error).toBeInstanceOf(NetworkError);
      expect((error as NetworkError).failureKind).toBe('timeout');
      expect(recordedRequests).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('rejects with RequestCancelledError when the caller aborts mid-request', async () => {
    const abortController = new AbortController();
    const { client } = createClient(neverSettles);

    const pendingReport = client.reportTag(reportRequest, credentials, abortController.signal);
    abortController.abort();

    await expect(pendingReport).rejects.toBeInstanceOf(RequestCancelledError);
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

describe('HttpApiClient error mapping (verified from backend source 2026-12-17)', () => {
  const activate = (client: HttpApiClient) =>
    client.activateDevice({ activationCode: 'ABC', deviceName: 'iPhone', platform: 'ios' });
  const lookup = (client: HttpApiClient) => client.lookupTag({ qrId: QR_ID }, credentials);
  const roster = (client: HttpApiClient) => client.downloadRoster(credentials);
  const activationRejectedBody = {
    message: 'The given data was invalid.',
    errors: {
      activation_code: ['This activation code is invalid, expired, or already used.'],
    },
  };

  it.each([
    ['activate', activate, 422, activationRejectedBody, ActivationCodeRejectedError],
    ['activate', activate, 429, { message: 'Too Many Attempts.' }, ActivationRateLimitedError],
    // The backend never sends these on activate; a 404 is a wrong URL, never "code rejected".
    ['activate', activate, 404, { message: 'Not Found' }, ContractError],
    ['activate', activate, 404, '<html>Tunnel not found</html>', ContractError],
    ['activate', activate, 404, '', ContractError],
    ['activate', activate, 401, undefined, ContractError],
    ['activate', activate, 410, undefined, ContractError],
    ['activate', activate, 400, undefined, ContractError],
    ['activate', activate, 500, undefined, NetworkError],
    ['lookup', lookup, 401, { message: 'Scanner authentication required.' }, DeviceRevokedError],
    ['lookup', lookup, 401, { message: 'Scanner is not authorized.' }, DeviceRevokedError],
    ['lookup', lookup, 403, { message: 'This cluster has no active clubs.' }, ClubInactiveError],
    ['lookup', lookup, 404, { message: 'Tag not found.' }, TagNotFoundError],
    ['lookup', lookup, 422, { message: 'The qr id field is invalid.' }, ContractError],
    ['lookup', lookup, 408, undefined, NetworkError],
    ['lookup', lookup, 429, undefined, NetworkError],
    ['lookup', lookup, 500, undefined, NetworkError],
    ['lookup', lookup, 503, '<html>maintenance</html>', NetworkError],
    ['lookup', lookup, 418, undefined, ContractError],
    ['roster', roster, 401, { message: 'Scanner is not authorized.' }, DeviceRevokedError],
    ['roster', roster, 403, { message: 'This cluster has no active clubs.' }, ClubInactiveError],
    ['roster', roster, 404, undefined, ContractError],
    ['roster', roster, 429, undefined, NetworkError],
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

  it('flags a throttled 429 as rate limited, on every endpoint, for the retry copy', async () => {
    const { client } = createClient(
      () => jsonResponse(429, {}),
      () => jsonResponse(429, {}),
    );

    await expect(lookup(client)).rejects.toMatchObject({ failureKind: 'rate_limited' });
    await expect(roster(client)).rejects.toMatchObject({ failureKind: 'rate_limited' });
  });

  it.each([401, 403, 404, 410, 422, 429])(
    'never turns an activation HTTP %i into a wipe (DeviceRevokedError)',
    async (httpStatus) => {
      const { client } = createClient(() => jsonResponse(httpStatus, {}));

      const error = await activate(client).catch((caughtError: unknown) => caughtError);

      expect(error).not.toBeInstanceOf(DeviceRevokedError);
    },
  );

  it('never reads the error body and makes exactly one request on a lookup 403 (no re-check)', async () => {
    const { client, recordedRequests } = createClient(() => jsonResponse(403, {}));

    await expect(lookup(client)).rejects.toBeInstanceOf(ClubInactiveError);
    expect(recordedRequests).toHaveLength(1);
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
      jsonResponse(200, { data: { ...riderWireFields, rider_name: undefined, club_name: 42 } }),
    );

    const error = (await client
      .lookupTag({ qrId: QR_ID }, credentials)
      .catch((caughtError: unknown) => caughtError)) as ContractError;

    expect(error).toBeInstanceOf(ContractError);
    expect(error.problem).toBe('schema_mismatch');
    expect(error.issues.map((issue) => issue.path.join('.')).sort()).toEqual([
      'data.club_name',
      'data.rider_name',
    ]);
    expect(error.message).not.toContain('Test Contact');
  });

  it.each([
    ['a non-hex qr_id_hash', { data: [{ ...validRosterWireBody.data[0], qr_id_hash: 'zz' }] }],
    ['a non-ISO valid_until', { meta: { ...validRosterWireBody.meta, valid_until: '16/12/2026' } }],
    ['a missing data list', { data: undefined }],
    ['an unwrapped roster', { data: undefined, riders: validRosterWireBody.data }],
  ])('rejects a roster with %s', async (_description, rosterOverrides) => {
    const { client } = createClient(() =>
      jsonResponse(200, { ...validRosterWireBody, ...rosterOverrides }),
    );

    await expect(client.downloadRoster(credentials)).rejects.toBeInstanceOf(ContractError);
  });

  it('rejects an activation response without a scanner UUID', async () => {
    const { client } = createClient(() =>
      jsonResponse(200, { data: { authentication_token: syntheticBearerValue } }),
    );

    await expect(
      client.activateDevice({ activationCode: 'A', deviceName: 'iPhone', platform: 'ios' }),
    ).rejects.toBeInstanceOf(ContractError);
  });
});

describe('HttpApiClient activation response tolerance', () => {
  it('still activates when the response has no club_cluster (the code is already spent)', async () => {
    const { client } = createClient(() =>
      jsonResponse(201, {
        data: { scanner_uuid: 'uuid-1', authentication_token: syntheticBearerValue },
      }),
    );

    await expect(
      client.activateDevice({ activationCode: 'A', deviceName: 'iPhone', platform: 'ios' }),
    ).resolves.toEqual({ scannerUuid: 'uuid-1', authenticationToken: syntheticBearerValue });
  });

  it('still activates when the club_cluster is malformed', async () => {
    const { client } = createClient(() =>
      jsonResponse(201, {
        data: {
          scanner_uuid: 'uuid-1',
          authentication_token: syntheticBearerValue,
          club_cluster: 'not an object',
        },
      }),
    );

    await expect(
      client.activateDevice({ activationCode: 'A', deviceName: 'iPhone', platform: 'ios' }),
    ).resolves.toEqual({ scannerUuid: 'uuid-1', authenticationToken: syntheticBearerValue });
  });

  it('rejects the old unwrapped activation response', async () => {
    const { client } = createClient(() =>
      jsonResponse(201, { scanner_uuid: 'uuid-1', authentication_token: syntheticBearerValue }),
    );

    await expect(
      client.activateDevice({ activationCode: 'A', deviceName: 'iPhone', platform: 'ios' }),
    ).rejects.toBeInstanceOf(ContractError);
  });
});
