// Live report-tag check (plan docs/plans/report-tag.md task 5.2). Runs ONLY through `npm run test:live`
// (jest.live.config.js); the default `npm test` / `npm run check` ignore __tests__/live/.
//
// Spends the ONE-TIME activation code: exactly one activate call, never retried. Then reports the test
// tag as 'damaged' twice and expects 'reported' then 'already_reported'. Two extra observation-only
// reports (a non-existent and a malformed inventory number) record the 404 and 422 statuses; neither
// touches a real tag. The error cases that could affect real data (401, 403, 409) are never triggered.
// Prints only HTTP statuses, outcome classes, field names and JSON types, never values (no inventory
// number, token, activation code or response values).
import type { ApiCredentials } from '../../src/api/ApiClient';
import { ApiError, ContractError, NetworkError } from '../../src/api/errors';
import { HttpApiClient } from '../../src/api/HttpApiClient';
import { normalizeActivationCode } from '../../src/session/deviceSession';

const REQUIRED_ENVIRONMENT_VARIABLE_NAMES = [
  'TMT_LIVE_API_BASE_URL',
  'TMT_LIVE_ACTIVATION_CODE',
  'TMT_LIVE_REPORT_INVENTORY_NUMBER',
] as const;
// Syntactically valid but (almost certainly) non-existent; and one that is not an inventory number at all.
const NON_EXISTENT_INVENTORY_NUMBER = 'TM-99999999';
const MALFORMED_INVENTORY_NUMBER = 'not-an-inventory-number';
const LIVE_TIMEOUT_IN_MILLISECONDS = 30_000;
const SAFE_FIELD_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;

function readLiveEnvironment() {
  const missingVariableNames = REQUIRED_ENVIRONMENT_VARIABLE_NAMES.filter(
    (variableName) => (process.env[variableName] ?? '').trim() === '',
  );
  if (missingVariableNames.length > 0) {
    throw new Error(
      `test:live (report-tag) needs these environment variables: ${missingVariableNames.join(', ')}. ` +
        'Set them in the shell for this one run (never in a file). See mobile/README.md.',
    );
  }
  return {
    apiBaseUrl: process.env.TMT_LIVE_API_BASE_URL!.trim(),
    activationCode: normalizeActivationCode(process.env.TMT_LIVE_ACTIVATION_CODE!),
    reportInventoryNumber: process.env.TMT_LIVE_REPORT_INVENTORY_NUMBER!.trim(),
  };
}

// Fails the suite before any request when the env is incomplete.
const liveEnvironment = readLiveEnvironment();

// ---- Value-free shape description ----

function describeJsonType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function safeFieldName(fieldName: string): string {
  return SAFE_FIELD_NAME_PATTERN.test(fieldName) ? fieldName : '<non-identifier key>';
}

function describeJsonShape(value: unknown, depth = 0): string {
  if (depth > 4 || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return describeJsonType(value);
  }
  const fieldDescriptions = Object.entries(value).map(
    ([fieldName, fieldValue]) =>
      `${safeFieldName(fieldName)}: ${describeJsonShape(fieldValue, depth + 1)}`,
  );
  return `{ ${fieldDescriptions.join(', ')} }`;
}

function describeResponseBodyShape(responseText: string): string {
  if (responseText.trim() === '') return '(empty body)';
  try {
    return describeJsonShape(JSON.parse(responseText));
  } catch {
    return '(not JSON)';
  }
}

function describeFailure(error: unknown): string {
  if (error instanceof ContractError) {
    return `${error.code} (${error.problem}, HTTP ${error.httpStatus ?? 'n/a'})`;
  }
  if (error instanceof NetworkError) {
    return `${error.code} (${error.failureKind}, HTTP ${error.httpStatus ?? 'n/a'})`;
  }
  if (error instanceof ApiError) {
    const httpStatus = (error as { httpStatus?: number }).httpStatus;
    return `${error.name} ${error.code}${httpStatus === undefined ? '' : ` (HTTP ${httpStatus})`}`;
  }
  return `unexpected ${error instanceof Error ? error.name : typeof error}`;
}

// ---- Recording fetch: every exchange, in call order (the report endpoint is called several times) ----

interface RecordedExchange {
  httpStatus: number;
  responseText: string;
}

const recordedExchanges: RecordedExchange[] = [];

const nodeFetch = (globalThis as { nodeFetchForLiveApiTests?: typeof fetch })
  .nodeFetchForLiveApiTests;
if (nodeFetch === undefined) {
  throw new Error('Run the live tests through `npm run test:live` (it provides Node fetch).');
}

const recordingFetch: typeof fetch = async (input, init) => {
  const response = await nodeFetch(input, init);
  recordedExchanges.push({
    httpStatus: response.status,
    responseText: await response.clone().text(),
  });
  return response;
};

// ---- The check ----

interface StepReport {
  stepName: string;
  isObservationOnly: boolean;
  succeeded: boolean;
  lines: string[];
}

// Runs one step that makes exactly one request, and describes that request's status and body shape.
async function runStep(
  stepName: string,
  isObservationOnly: boolean,
  performStep: () => Promise<string[]>,
): Promise<StepReport> {
  const exchangeCountBeforeStep = recordedExchanges.length;
  let succeeded = false;
  let lines: string[];
  try {
    lines = await performStep();
    succeeded = true;
  } catch (error) {
    lines = [`outcome: ${describeFailure(error)}`];
  }
  const recordedExchange = recordedExchanges[exchangeCountBeforeStep];
  if (recordedExchange !== undefined) {
    lines.unshift(
      `HTTP ${recordedExchange.httpStatus}`,
      `body shape: ${describeResponseBodyShape(recordedExchange.responseText)}`,
    );
  }
  return { stepName, isObservationOnly, succeeded, lines };
}

describe('live report-tag check (report-tag plan task 5.2)', () => {
  it('activates once, reports the test tag twice, and observes the 404 and 422 statuses', async () => {
    const httpApiClient = new HttpApiClient({
      apiBaseUrl: liveEnvironment.apiBaseUrl,
      fetchImplementation: recordingFetch,
      timeoutInMillisecondsByEndpoint: {
        activate: LIVE_TIMEOUT_IN_MILLISECONDS,
        reportTag: LIVE_TIMEOUT_IN_MILLISECONDS,
      },
    });

    // One activate call, no retry: the code is single-use.
    let credentials: ApiCredentials | undefined;
    const stepReports: StepReport[] = [];
    stepReports.push(
      await runStep('activate', false, async () => {
        const deviceActivation = await httpApiClient.activateDevice({
          activationCode: liveEnvironment.activationCode,
          deviceName: 'TMT live report-tag check',
          platform: 'ios',
        });
        credentials = { authenticationToken: deviceActivation.authenticationToken };
        return [];
      }),
    );

    if (credentials !== undefined) {
      const authenticatedCredentials = credentials;
      const reportExpecting = (expectedStatus: 'reported' | 'already_reported') => async () => {
        const reportTagResult = await httpApiClient.reportTag(
          { inventoryNumber: liveEnvironment.reportInventoryNumber, reason: 'damaged' },
          authenticatedCredentials,
        );
        if (reportTagResult.status !== expectedStatus) {
          throw new Error(`expected ${expectedStatus}, got ${reportTagResult.status}`);
        }
        return [`status: ${reportTagResult.status} (as expected)`];
      };
      stepReports.push(
        await runStep('report (first)', false, reportExpecting('reported')),
        await runStep('report (repeat, same reason)', false, reportExpecting('already_reported')),
      );

      // Observation only: record the status the backend answers, whatever it is.
      for (const [stepName, inventoryNumber] of [
        ['OBSERVATION report non-existent number', NON_EXISTENT_INVENTORY_NUMBER],
        ['OBSERVATION report malformed number', MALFORMED_INVENTORY_NUMBER],
      ] as const) {
        stepReports.push(
          await runStep(stepName, true, async () => {
            await httpApiClient.reportTag(
              { inventoryNumber, reason: 'damaged' },
              authenticatedCredentials,
            );
            return ['unexpectedly succeeded'];
          }),
        );
      }
    }

    const reportText = stepReports
      .map(
        ({ stepName, isObservationOnly, succeeded, lines }) =>
          `\n[${stepName}] ${isObservationOnly ? 'observed' : succeeded ? 'OK' : 'FAILED'}\n` +
          lines.map((line) => `  ${line}`).join('\n'),
      )
      .join('\n');
    process.stdout.write(`\nLive report-tag report${reportText}\n\n`);

    const failedStepNames = stepReports
      .filter((stepReport) => !stepReport.isObservationOnly && !stepReport.succeeded)
      .map((stepReport) => stepReport.stepName);
    expect(failedStepNames).toEqual([]);
  }, 120_000);
});
