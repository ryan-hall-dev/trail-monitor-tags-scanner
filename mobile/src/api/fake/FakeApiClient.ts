// DEMO ONLY (ADR 0002). The ApiClient used when EXPO_PUBLIC_DEMO_MODE=1, loaded only through the
// inline require in createApiClient. Responses are built in wire format from the fixtures and
// parsed with the real schemas, so the demo exercises the same mapping as production.
//
// Scenario switches are module state so tests and the future debug deep link can flip them
// (updateFakeApiScenario / resetFakeApiScenario).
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
} from '../ApiClient';
import {
  ActivationCodeRejectedError,
  DeviceRevokedError,
  NetworkError,
  RequestCancelledError,
  TagConflictError,
  TagNotFoundError,
  createApiErrorForOutcome,
  type ApiEndpointName,
} from '../errors';
import {
  activateResponseSchema,
  lookupResponseSchema,
  reportTagResponseSchema,
  rosterResponseSchema,
} from '../schemas';
import {
  DEMO_ACCEPTED_ACTIVATION_CODE,
  DEMO_CLUB_CLUSTER_NAME,
  DEMO_CLUB_NAME,
  DEMO_FIXTURE_SENTINEL,
  DEMO_REPORT_INVENTORY_NUMBER_CONFLICT,
  DEMO_REPORT_INVENTORY_NUMBER_MALFORMED,
  DEMO_REPORT_INVENTORY_NUMBER_NOT_FOUND,
  DEMO_REPORT_INVENTORY_NUMBER_SERVER_ERROR,
  DEMO_SCANNER_UUID,
  DEMO_TAG_FIXTURES,
} from './fixtures';

const DEMO_CLUB_CLUSTER_ID = 1;
const DEMO_CLUB_ID = 1;
const ONE_DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;
// "Roster expiring soon" preset: long enough to sync, short enough to watch it expire.
export const ROSTER_EXPIRING_SOON_VALID_FOR_MILLISECONDS = 2 * 60 * 1000;

// Statuses the fake mimics for its simulated HTTP failures (same as the table in errors.ts).
const SIMULATED_UNAUTHORIZED_STATUS = 401;
const SIMULATED_NOT_FOUND_STATUS = 404;
const SIMULATED_UNPROCESSABLE_STATUS = 422;
const SIMULATED_CONFLICT_STATUS = 409;
const SIMULATED_SERVER_ERROR_STATUS = 503;

export interface FakeApiScenario {
  // Authenticated calls answer 401, as after an admin revokes the device.
  isDeviceRevoked: boolean;
  // Every call fails like a dropped connection.
  isNetworkOffline: boolean;
  // valid_until of a downloaded roster = now + this. Default 24 h, like the real backend.
  rosterValidForMilliseconds: number;
  simulatedLatencyInMilliseconds: number;
}

const DEFAULT_FAKE_API_SCENARIO: FakeApiScenario = {
  isDeviceRevoked: false,
  isNetworkOffline: false,
  rosterValidForMilliseconds: ONE_DAY_IN_MILLISECONDS,
  simulatedLatencyInMilliseconds: 0,
};

let currentFakeApiScenario: FakeApiScenario = { ...DEFAULT_FAKE_API_SCENARIO };

export function getFakeApiScenario(): FakeApiScenario {
  return { ...currentFakeApiScenario };
}

export function updateFakeApiScenario(scenarioChanges: Partial<FakeApiScenario>): void {
  currentFakeApiScenario = { ...currentFakeApiScenario, ...scenarioChanges };
}

export function resetFakeApiScenario(): void {
  currentFakeApiScenario = { ...DEFAULT_FAKE_API_SCENARIO };
}

// The backend's Laravel toIso8601String() format: "2026-12-18T10:00:00+00:00", not "...Z".
function formatIso8601WithUtcOffset(date: Date): string {
  return `${date.toISOString().slice(0, 19)}+00:00`;
}

// Built at runtime: a fixed, obviously fake bearer value for the demo device.
function createDemoBearerValue(): string {
  return ['demo', 'scanner', 'session'].join('-');
}

function waitForSimulatedLatency(
  endpointName: ApiEndpointName,
  latencyInMilliseconds: number,
  signal: AbortSignal | undefined,
): Promise<void> {
  if (signal?.aborted) return Promise.reject(new RequestCancelledError(endpointName));
  if (latencyInMilliseconds <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(latencyTimeoutHandle);
      reject(new RequestCancelledError(endpointName));
    };
    const latencyTimeoutHandle = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, latencyInMilliseconds);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface FakeApiClientOptions {
  now?: () => Date;
}

export class FakeApiClient implements ApiClient {
  // Keeps the sentinel in every bundle that contains the fake (the bundle check's positive proof).
  readonly demoFixtureSentinel = DEMO_FIXTURE_SENTINEL;
  private readonly now: () => Date;
  // Inventory numbers already reported on this client, so a repeat answers already_reported.
  private readonly reportedInventoryNumbers = new Set<string>();

  constructor(options: FakeApiClientOptions = {}) {
    this.now = options.now ?? (() => new Date());
  }

  async activateDevice(
    request: ActivateDeviceRequest,
    signal?: AbortSignal,
  ): Promise<DeviceActivation> {
    await this.simulateTransport('activate', signal);
    const normalizedActivationCode = request.activationCode.trim().toUpperCase();
    if (normalizedActivationCode !== DEMO_ACCEPTED_ACTIVATION_CODE) {
      throw new ActivationCodeRejectedError(SIMULATED_UNPROCESSABLE_STATUS);
    }
    return activateResponseSchema.parse({
      data: {
        scanner_uuid: DEMO_SCANNER_UUID,
        authentication_token: createDemoBearerValue(),
        token_type: 'Bearer',
        club_cluster: { id: DEMO_CLUB_CLUSTER_ID, name: DEMO_CLUB_CLUSTER_NAME },
        clubs: [{ id: DEMO_CLUB_ID, name: DEMO_CLUB_NAME }],
      },
    });
  }

  async lookupTag(
    request: TagLookupRequest,
    credentials: ApiCredentials,
    signal?: AbortSignal,
  ): Promise<TagLookupResult> {
    await this.simulateAuthenticatedTransport('lookup', credentials, signal);
    const normalizedQrId = request.qrId.toLowerCase();
    const fixture = DEMO_TAG_FIXTURES.find(
      (candidate) => candidate.isInDemoClub && candidate.qrText === normalizedQrId,
    );
    if (fixture === undefined) throw new TagNotFoundError(SIMULATED_NOT_FOUND_STATUS);
    return lookupResponseSchema.parse({ data: fixture.wireRider });
  }

  async downloadRoster(credentials: ApiCredentials, signal?: AbortSignal): Promise<RosterDownload> {
    await this.simulateAuthenticatedTransport('roster', credentials, signal);
    const validUntil = new Date(
      this.now().getTime() + currentFakeApiScenario.rosterValidForMilliseconds,
    );
    const rosterRows = DEMO_TAG_FIXTURES.filter((fixture) => fixture.isInDemoClub).map(
      (fixture) => ({
        qr_id_hash: fixture.qrIdHash,
        ...fixture.wireRider,
        valid_from: fixture.tagValidFrom,
        valid_until: fixture.tagValidUntil,
      }),
    );
    return rosterResponseSchema.parse({
      data: rosterRows,
      meta: {
        club_cluster: { id: DEMO_CLUB_CLUSTER_ID, name: DEMO_CLUB_CLUSTER_NAME },
        clubs: [{ id: DEMO_CLUB_ID, name: DEMO_CLUB_NAME }],
        generated_at: formatIso8601WithUtcOffset(this.now()),
        valid_until: formatIso8601WithUtcOffset(validUntil),
        count: rosterRows.length,
      },
    });
  }

  async reportTag(
    request: ReportTagRequest,
    credentials: ApiCredentials,
    signal?: AbortSignal,
  ): Promise<ReportTagResult> {
    await this.simulateAuthenticatedTransport('reportTag', credentials, signal);
    const inventoryNumber = request.inventoryNumber.trim().toUpperCase();
    switch (inventoryNumber) {
      case DEMO_REPORT_INVENTORY_NUMBER_NOT_FOUND:
        throw new TagNotFoundError(SIMULATED_NOT_FOUND_STATUS);
      case DEMO_REPORT_INVENTORY_NUMBER_CONFLICT:
        throw new TagConflictError(SIMULATED_CONFLICT_STATUS);
      case DEMO_REPORT_INVENTORY_NUMBER_MALFORMED:
        throw createApiErrorForOutcome(
          'reportTag',
          'unexpected_status',
          SIMULATED_UNPROCESSABLE_STATUS,
        );
      case DEMO_REPORT_INVENTORY_NUMBER_SERVER_ERROR:
        throw new NetworkError('reportTag', 'server_error', {
          httpStatus: SIMULATED_SERVER_ERROR_STATUS,
        });
    }
    const status = this.reportedInventoryNumbers.has(inventoryNumber)
      ? 'already_reported'
      : 'reported';
    this.reportedInventoryNumbers.add(inventoryNumber);
    return reportTagResponseSchema.parse({ data: { status } });
  }

  private async simulateTransport(
    endpointName: ApiEndpointName,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    await waitForSimulatedLatency(
      endpointName,
      currentFakeApiScenario.simulatedLatencyInMilliseconds,
      signal,
    );
    if (currentFakeApiScenario.isNetworkOffline) {
      throw new NetworkError(endpointName, 'connection_failed');
    }
  }

  private async simulateAuthenticatedTransport(
    endpointName: ApiEndpointName,
    credentials: ApiCredentials,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    await this.simulateTransport(endpointName, signal);
    if (currentFakeApiScenario.isDeviceRevoked || credentials.authenticationToken.trim() === '') {
      throw new DeviceRevokedError(endpointName, SIMULATED_UNAUTHORIZED_STATUS);
    }
  }
}
