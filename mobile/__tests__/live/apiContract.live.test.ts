// Live API contract check (plan task 6.1; updated for the club cluster and scan reasons). Runs ONLY through `npm run test:live` (jest.live.config.js);
// the default `npm test` / `npm run check` ignore __tests__/live/.
//
// Expects the wire shapes verified from the backend source on 2026-12-17, and 2026-12-18 for the club cluster and reasons (everything wrapped in
// `data`; roster `meta.valid_until` is ISO 8601 with an offset): the real HttpApiClient and its zod
// schemas do the parsing, so a mismatch shows up here as DIFFERS with the field paths.
//
// Spends the ONE-TIME activation code: exactly one activate call, never retried. The token stays in
// memory. The report prints only HTTP statuses, field names, JSON types and schema issue paths,
// never values (no rider names, phones, tokens, QR text or hashes).
//
// TMT_LIVE_TEST_QR_TEXT is OPTIONAL. When set (64 hex) the lookup step and the roster's
// "test tag hash found" line run; when unset or blank both are skipped and the report says so.
import { createHash } from 'node:crypto';

import type { ApiCredentials } from '../../src/api/ApiClient';
import { ApiError, ContractError, NetworkError } from '../../src/api/errors';
import { HttpApiClient } from '../../src/api/HttpApiClient';
import { API_PATHS } from '../../src/api/schemas';
import { normalizeActivationCode } from '../../src/session/deviceSession';

const REQUIRED_ENVIRONMENT_VARIABLE_NAMES = [
  'TMT_LIVE_API_BASE_URL',
  'TMT_LIVE_ACTIVATION_CODE',
] as const;
const QR_TEXT_PATTERN = /^[0-9a-f]{64}$/i;
const KNOWN_TAG_STATUSES = ['valid', 'expired', 'revoked'];
// Generous budgets: this checks the response shapes, not latency (the app's lookup budget is 2 s).
const LIVE_TIMEOUT_IN_MILLISECONDS = 30_000;
const SAFE_FIELD_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;

function readLiveEnvironment() {
  const missingVariableNames = REQUIRED_ENVIRONMENT_VARIABLE_NAMES.filter(
    (variableName) => (process.env[variableName] ?? '').trim() === '',
  );
  if (missingVariableNames.length > 0) {
    throw new Error(
      `test:live needs these environment variables: ${missingVariableNames.join(', ')}. ` +
        'Set them in the shell for this one run (never in a file). See mobile/README.md.',
    );
  }
  const rawTestQrText = (process.env.TMT_LIVE_TEST_QR_TEXT ?? '').trim();
  if (rawTestQrText !== '' && !QR_TEXT_PATTERN.test(rawTestQrText)) {
    throw new Error('TMT_LIVE_TEST_QR_TEXT, when set, must be the 64-hex QR text of the test tag.');
  }
  return {
    apiBaseUrl: process.env.TMT_LIVE_API_BASE_URL!.trim(),
    // Same normalisation as the app's activation (trim + uppercase), so the check sends what a user's
    // typed code would send.
    activationCode: normalizeActivationCode(process.env.TMT_LIVE_ACTIVATION_CODE!),
    // undefined when the optional variable is unset or blank: lookup is then skipped.
    testQrText: rawTestQrText === '' ? undefined : rawTestQrText.toLowerCase(),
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

// e.g. { scanner_uuid: string, riders: array(12) of { tag_status: string, ... } }. Array element
// shapes are merged so a field present in only some elements still shows, with all its types.
function describeJsonShape(value: unknown, depth = 0): string {
  if (depth > 4) return describeJsonType(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return 'array(0)';
    const allElementsAreObjects = value.every(
      (element) => element !== null && typeof element === 'object' && !Array.isArray(element),
    );
    if (!allElementsAreObjects) {
      const elementTypes = [...new Set(value.map(describeJsonType))].join(' | ');
      return `array(${value.length}) of ${elementTypes}`;
    }
    const typesByFieldName = new Map<string, Set<string>>();
    for (const element of value as Record<string, unknown>[]) {
      for (const [fieldName, fieldValue] of Object.entries(element)) {
        const fieldTypes = typesByFieldName.get(fieldName) ?? new Set<string>();
        fieldTypes.add(describeJsonShape(fieldValue, depth + 1));
        typesByFieldName.set(fieldName, fieldTypes);
      }
    }
    const fieldDescriptions = [...typesByFieldName].map(
      ([fieldName, fieldTypes]) => `${safeFieldName(fieldName)}: ${[...fieldTypes].join(' | ')}`,
    );
    return `array(${value.length}) of { ${fieldDescriptions.join(', ')} }`;
  }
  if (value !== null && typeof value === 'object') {
    const fieldDescriptions = Object.entries(value).map(
      ([fieldName, fieldValue]) =>
        `${safeFieldName(fieldName)}: ${describeJsonShape(fieldValue, depth + 1)}`,
    );
    return `{ ${fieldDescriptions.join(', ')} }`;
  }
  return describeJsonType(value);
}

// A key that does not look like a field name (e.g. a hash or a name used as a map key) is masked.
function safeFieldName(fieldName: string): string {
  return SAFE_FIELD_NAME_PATTERN.test(fieldName) ? fieldName : '<non-identifier key>';
}

function describeResponseBodyShape(responseText: string): string {
  if (responseText.trim() === '') return '(empty body)';
  try {
    return describeJsonShape(JSON.parse(responseText));
  } catch {
    return '(not JSON)';
  }
}

// Zod issue paths with array indices collapsed (riders.12.ice_phone -> riders[].ice_phone), plus
// the issue code and expected type. Zod messages are not printed.
function describeContractIssues(contractError: ContractError): string[] {
  const issueDescriptions = contractError.issues.map((issue) => {
    const detailedIssue = issue as {
      path: readonly PropertyKey[];
      code?: string;
      expected?: unknown;
    };
    const issuePath = detailedIssue.path
      .map((pathSegment) =>
        typeof pathSegment === 'number' ? '[]' : safeFieldName(String(pathSegment)),
      )
      .join('.')
      .replace(/\.\[\]/g, '[]');
    const expectedType =
      typeof detailedIssue.expected === 'string' ? `, expected ${detailedIssue.expected}` : '';
    return `${issuePath || '(root)'}: ${detailedIssue.code ?? 'issue'}${expectedType}`;
  });
  return [...new Set(issueDescriptions)];
}

function describeFailure(error: unknown): string {
  if (error instanceof ContractError) {
    return `${error.code} (${error.problem}, HTTP ${error.httpStatus ?? 'n/a'})`;
  }
  if (error instanceof NetworkError) {
    const causeName = error.cause instanceof Error ? error.cause.name : typeof error.cause;
    return `${error.code} (${error.failureKind}, HTTP ${error.httpStatus ?? 'n/a'}, cause ${causeName})`;
  }
  if (error instanceof ApiError) {
    const httpStatus = (error as { httpStatus?: number }).httpStatus;
    return `${error.name} ${error.code}${httpStatus === undefined ? '' : ` (HTTP ${httpStatus})`}`;
  }
  return `unexpected ${error instanceof Error ? error.name : typeof error}`;
}

// ---- Recording fetch: keeps each response's status and body in memory for the shape report ----

interface RecordedExchange {
  httpStatus: number;
  responseText: string;
}

const recordedExchangesByUrl = new Map<string, RecordedExchange>();

// Node's own fetch, kept by test-support/liveApiTestEnvironment.js (the global fetch is Expo's stub).
const nodeFetch = (globalThis as { nodeFetchForLiveApiTests?: typeof fetch })
  .nodeFetchForLiveApiTests;
if (nodeFetch === undefined) {
  throw new Error('Run the live tests through `npm run test:live` (it provides Node fetch).');
}

const recordingFetch: typeof fetch = async (input, init) => {
  const response = await nodeFetch(input, init);
  const responseText = await response.clone().text();
  recordedExchangesByUrl.set(String(input), {
    httpStatus: response.status,
    responseText,
  });
  return response;
};

// ---- The check ----

interface StepReport {
  stepName: string;
  outcome: 'matched' | 'differs' | 'skipped';
  lines: string[];
}

async function runStep(
  stepName: string,
  apiPath: string,
  performStep: () => Promise<string[]>,
): Promise<StepReport> {
  let outcome: StepReport['outcome'] = 'differs';
  let lines: string[];
  try {
    lines = await performStep();
    outcome = 'matched';
  } catch (error) {
    lines = [`FAILED: ${describeFailure(error)}`];
    if (error instanceof ContractError) {
      lines.push(...describeContractIssues(error).map((issue) => `schema issue: ${issue}`));
    }
  }
  const recordedExchange = [...recordedExchangesByUrl].find(([url]) => url.endsWith(apiPath));
  if (recordedExchange !== undefined) {
    lines.unshift(
      `HTTP ${recordedExchange[1].httpStatus}`,
      `body shape: ${describeResponseBodyShape(recordedExchange[1].responseText)}`,
    );
  }
  return { stepName, outcome, lines };
}

describe('live API contract (task 6.1)', () => {
  it('activates once, downloads the roster and looks up the test tag', async () => {
    const httpApiClient = new HttpApiClient({
      apiBaseUrl: liveEnvironment.apiBaseUrl,
      fetchImplementation: recordingFetch,
      timeoutInMillisecondsByEndpoint: {
        activate: LIVE_TIMEOUT_IN_MILLISECONDS,
        roster: LIVE_TIMEOUT_IN_MILLISECONDS,
        lookup: LIVE_TIMEOUT_IN_MILLISECONDS,
      },
    });

    // One activate call, no retry: the code is single-use.
    let credentials: ApiCredentials | undefined;
    const stepReports: StepReport[] = [];
    stepReports.push(
      await runStep('activate', API_PATHS.activate, async () => {
        const deviceActivation = await httpApiClient.activateDevice({
          activationCode: liveEnvironment.activationCode,
          deviceName: 'TMT live contract check',
          platform: 'ios',
        });
        credentials = { authenticationToken: deviceActivation.authenticationToken };
        return [`cluster name in activation response: ${deviceActivation.clubName ? 'yes' : 'NO'}`];
      }),
    );

    if (credentials !== undefined) {
      const authenticatedCredentials = credentials;
      const testQrText = liveEnvironment.testQrText;
      const testQrIdHash =
        testQrText === undefined
          ? undefined
          : createHash('sha256').update(testQrText, 'utf8').digest('hex');
      stepReports.push(
        await runStep('roster', API_PATHS.roster, async () => {
          const rosterDownload = await httpApiClient.downloadRoster(authenticatedCredentials);
          const testTagLine =
            testQrIdHash === undefined
              ? 'test tag hash check skipped: TMT_LIVE_TEST_QR_TEXT not set'
              : `test tag hash found in roster: ${rosterDownload.entries.some((rosterEntry) => rosterEntry.qrIdHash === testQrIdHash) ? 'yes' : 'NO'}`;
          return [
            `entries: ${rosterDownload.entries.length}`,
            `cluster name in meta: ${rosterDownload.clubName ? 'yes' : 'NO'}`,
            `valid_until parses as a date: ${Number.isNaN(Date.parse(rosterDownload.validUntil)) ? 'NO' : 'yes'}`,
            testTagLine,
            `rows with a reason: ${rosterDownload.entries.filter((rosterEntry) => rosterEntry.reason !== undefined).length} of ${rosterDownload.entries.length}`,
            `rows with an inventory number: ${rosterDownload.entries.filter((rosterEntry) => rosterEntry.inventoryNumber !== undefined).length} of ${rosterDownload.entries.length}`,
          ];
        }),
        testQrText === undefined
          ? {
              stepName: 'lookup',
              outcome: 'skipped',
              lines: ['lookup skipped: TMT_LIVE_TEST_QR_TEXT not set'],
            }
          : await runStep('lookup', API_PATHS.lookup, async () => {
              const tagLookupResult = await httpApiClient.lookupTag(
                { qrId: testQrText },
                authenticatedCredentials,
              );
              const tagStatus = KNOWN_TAG_STATUSES.includes(tagLookupResult.tagStatus)
                ? tagLookupResult.tagStatus
                : 'unrecognised (maps to Unable to verify)';
              return [
                `tag_status: ${tagStatus}`,
                `reason present: ${tagLookupResult.reason === undefined ? 'no' : 'yes'}`,
                `emergency contact present: ${tagLookupResult.emergencyContact ? 'yes' : 'no'}`,
              ];
            }),
      );
    }

    const reportText = stepReports
      .map(
        ({ stepName, outcome, lines }) =>
          `\n[${stepName}] ${{ matched: 'MATCHES schema', differs: 'DIFFERS', skipped: 'SKIPPED' }[outcome]}\n` +
          lines.map((line) => `  ${line}`).join('\n'),
      )
      .join('\n');
    const namesWithOutcome = (outcome: StepReport['outcome']) =>
      stepReports
        .filter((stepReport) => stepReport.outcome === outcome)
        .map((stepReport) => stepReport.stepName);
    const summaryText = `\nSummary: matched [${namesWithOutcome('matched').join(', ')}], differs [${namesWithOutcome('differs').join(', ')}], skipped [${namesWithOutcome('skipped').join(', ')}]`;
    process.stdout.write(`\nLive API contract report${reportText}\n${summaryText}\n\n`);

    expect(namesWithOutcome('differs')).toEqual([]);
    // A skipped lookup is not a pass: only the steps that really ran must have matched.
    const expectedSkippedStepNames = liveEnvironment.testQrText === undefined ? ['lookup'] : [];
    expect(namesWithOutcome('skipped')).toEqual(expectedSkippedStepNames);
    expect(namesWithOutcome('matched')).toEqual(
      ['activate', 'roster', 'lookup'].filter((name) => !expectedSkippedStepNames.includes(name)),
    );
  }, 120_000);
});
