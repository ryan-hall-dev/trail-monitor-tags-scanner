// useReportTag against a stub client (outcome mapping, wipe rules, guards) and against the real
// FakeApiClient (request body, outcomes). The logger spy proves no log argument holds the typed number.
import { act, renderHook, waitFor } from '@testing-library/react-native';

import type { ApiClient, ReportTagRequest, ReportTagResult } from '../../../src/api/ApiClient';
import { getSharedApiClient } from '../../../src/api/createApiClient';
import {
  ClubInactiveError,
  ContractError,
  DeviceRevokedError,
  NetworkError,
  RequestCancelledError,
  TagConflictError,
  TagNotFoundError,
} from '../../../src/api/errors';
import {
  FakeApiClient,
  resetFakeApiScenario,
  updateFakeApiScenario,
} from '../../../src/api/fake/FakeApiClient';
import { logger } from '../../../src/logging/logger';
import {
  REPORT_TAG_FAILURE_ACTION,
  REPORT_TAG_OUTCOME_COPY,
} from '../../../src/features/report-tag/reportTagCopy';
import { useReportTag } from '../../../src/features/report-tag/useReportTag';
import { getAuthenticationCredentials, wipeDevice } from '../../../src/session/deviceSession';

jest.mock('../../../src/api/createApiClient', () => ({ getSharedApiClient: jest.fn() }));
jest.mock('../../../src/session/deviceSession', () => ({
  getAuthenticationCredentials: jest.fn(),
  wipeDevice: jest.fn(),
}));
jest.mock('../../../src/session/appLock', () => ({ recordAppActivity: jest.fn() }));

const getSharedApiClientMock = jest.mocked(getSharedApiClient);
const wipeDeviceMock = jest.mocked(wipeDevice);

const TYPED_NUMBER = 'tm-00000077';
const NORMALIZED_NUMBER = 'TM-00000077';
const CREDENTIALS = { scannerUuid: 'u', authenticationToken: 't' };

function stubClient(reportTag: ApiClient['reportTag']): ApiClient {
  const unused = jest.fn(async () => {
    throw new Error('not used');
  });
  return { activateDevice: unused, lookupTag: unused, downloadRoster: unused, reportTag };
}

function useClient(reportTag: ApiClient['reportTag']) {
  getSharedApiClientMock.mockReturnValue(stubClient(reportTag));
}

const logSpies = () => [
  jest.spyOn(logger, 'debug'),
  jest.spyOn(logger, 'info'),
  jest.spyOn(logger, 'warn'),
  jest.spyOn(logger, 'error'),
];

function expectNothingLoggedWithNumber(spies: jest.SpyInstance[]) {
  const serialisedCalls = JSON.stringify(spies.flatMap((spy) => spy.mock.calls)).toUpperCase();
  expect(serialisedCalls).not.toContain(NORMALIZED_NUMBER);
  expect(serialisedCalls).not.toContain('00000077');
}

async function renderFilledHook() {
  const rendered = await renderHook(() => useReportTag());
  await act(async () => {
    rendered.result.current.updateInventoryNumberText(TYPED_NUMBER);
    rendered.result.current.selectReason('lost');
  });
  await act(async () => rendered.result.current.continueToConfirm());
  return rendered;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  jest.mocked(getAuthenticationCredentials).mockResolvedValue(CREDENTIALS);
  wipeDeviceMock.mockResolvedValue(undefined);
  resetFakeApiScenario();
});

describe('useReportTag form rules', () => {
  it('cannot continue without a valid number and a reason', async () => {
    const { result } = await renderHook(() => useReportTag());
    expect(result.current.canContinue).toBe(false);
    await act(async () => result.current.updateInventoryNumberText('TM-'));
    await act(async () => result.current.selectReason('damaged'));
    expect(result.current.canContinue).toBe(false);
    await act(async () => result.current.continueToConfirm());
    expect(result.current.phase).toBe('form');
    // Trying Continue marks the field touched, so the error for "TM-" shows.
    expect(result.current.isInventoryNumberErrorVisible).toBe(true);
  });

  it('shows the number error only after it was touched, then goes to confirm when valid', async () => {
    const { result } = await renderHook(() => useReportTag());
    await act(async () => result.current.updateInventoryNumberText('abc'));
    expect(result.current.isInventoryNumberErrorVisible).toBe(false);
    await act(async () => result.current.markInventoryNumberTouched());
    expect(result.current.isInventoryNumberErrorVisible).toBe(true);
    await act(async () => result.current.updateInventoryNumberText(TYPED_NUMBER));
    await act(async () => result.current.selectReason('stolen'));
    await act(async () => result.current.continueToConfirm());
    expect(result.current.phase).toBe('confirm');
    await act(async () => result.current.backToForm());
    expect(result.current.phase).toBe('form');
    expect(result.current.inventoryNumberText).toBe(TYPED_NUMBER);
  });
});

describe('useReportTag outcome mapping', () => {
  const failureCases: [string, Error, keyof typeof REPORT_TAG_OUTCOME_COPY][] = [
    ['connection_failed', new NetworkError('reportTag', 'connection_failed'), 'not_sent_offline'],
    ['timeout', new NetworkError('reportTag', 'timeout'), 'may_have_been_received'],
    ['server_error', new NetworkError('reportTag', 'server_error'), 'may_have_been_received'],
    ['rate_limited', new NetworkError('reportTag', 'rate_limited'), 'rate_limited'],
    [
      'unexpected_status',
      new ContractError('reportTag', 'unexpected_status', { httpStatus: 500 }),
      'unknown_failure',
    ],
    [
      'schema_mismatch',
      new ContractError('reportTag', 'schema_mismatch', { httpStatus: 200 }),
      'unknown_failure',
    ],
    [
      '422',
      new ContractError('reportTag', 'unexpected_status', { httpStatus: 422 }),
      'invalid_number',
    ],
    ['404', new TagNotFoundError(404), 'tag_not_found'],
    ['409', new TagConflictError(409), 'tag_conflict'],
    ['403', new ClubInactiveError('reportTag', 403), 'no_active_clubs'],
    ['non-api error', new Error('boom'), 'unknown_failure'],
  ];

  it.each(failureCases)(
    '%s gives the right result and never wipes',
    async (_label, error, expected) => {
      useClient(jest.fn().mockRejectedValue(error));
      const { result } = await renderFilledHook();
      await act(async () => result.current.sendReport());
      await waitFor(() => expect(result.current.phase).toBe('result'));
      expect(result.current.outcome).toBe(expected);
      expect(wipeDeviceMock).not.toHaveBeenCalled();
    },
  );

  it('never claims the tag is blocked for a failure', async () => {
    for (const [outcome, copy] of Object.entries(REPORT_TAG_OUTCOME_COPY)) {
      if (outcome === 'reported' || outcome === 'already_reported') continue;
      expect(`${copy.title} ${copy.message}`).not.toMatch(
        /\bblocked\b(?!\.)|is now blocked|is blocked/,
      );
    }
    expect(REPORT_TAG_OUTCOME_COPY.tag_conflict.message).toBe(
      'This tag was already replaced, or already reported with a different reason. Contact the platform admin.',
    );
  });

  it.each(['reported', 'already_reported'] as const)('%s is a success result', async (status) => {
    const reportTag = jest.fn(async (): Promise<ReportTagResult> => ({ status }));
    useClient(reportTag);
    const { result } = await renderFilledHook();
    await act(async () => result.current.sendReport());
    await waitFor(() => expect(result.current.outcome).toBe(status));
    expect(reportTag).toHaveBeenCalledWith(
      { inventoryNumber: NORMALIZED_NUMBER, reason: 'lost' },
      CREDENTIALS,
      expect.any(AbortSignal),
    );
  });

  it('tryAgain returns to confirm', async () => {
    useClient(jest.fn().mockRejectedValue(new NetworkError('reportTag', 'connection_failed')));
    const { result } = await renderFilledHook();
    await act(async () => result.current.sendReport());
    await waitFor(() => expect(result.current.phase).toBe('result'));
    await act(async () => result.current.tryAgain());
    expect(result.current.phase).toBe('confirm');
    expect(result.current.outcome).toBeUndefined();
  });

  it('editNumber returns to the form keeping the number and reason', async () => {
    useClient(jest.fn().mockRejectedValue(new TagNotFoundError(404)));
    const { result } = await renderFilledHook();
    const numberText = result.current.inventoryNumberText;
    await act(async () => result.current.sendReport());
    await waitFor(() => expect(result.current.phase).toBe('result'));
    await act(async () => result.current.editNumber());
    expect(result.current.phase).toBe('form');
    expect(result.current.outcome).toBeUndefined();
    expect(result.current.inventoryNumberText).toBe(numberText);
    expect(result.current.reason).toBe('lost');
  });

  it('maps each outcome to the right failure action', () => {
    expect(REPORT_TAG_FAILURE_ACTION).toMatchObject({
      invalid_number: 'edit_number',
      tag_not_found: 'edit_number',
      tag_conflict: 'none',
      no_active_clubs: 'none',
      not_sent_offline: 'try_again',
      may_have_been_received: 'try_again',
      rate_limited: 'try_again',
      unknown_failure: 'try_again',
    });
  });
});

describe('useReportTag 401', () => {
  it('wipes the device as revoked, shows no result, and logs no number', async () => {
    const spies = logSpies();
    useClient(jest.fn().mockRejectedValue(new DeviceRevokedError('reportTag', 401)));
    const { result } = await renderFilledHook();
    await act(async () => result.current.sendReport());
    await waitFor(() => expect(wipeDeviceMock).toHaveBeenCalledWith('revoked'));
    expect(wipeDeviceMock).toHaveBeenCalledTimes(1);
    expect(result.current.outcome).toBeUndefined();
    expectNothingLoggedWithNumber(spies);
  });

  it('falls back to a failure result when the wipe itself fails', async () => {
    wipeDeviceMock.mockRejectedValue(new Error('disk'));
    useClient(jest.fn().mockRejectedValue(new DeviceRevokedError('reportTag', 401)));
    const { result } = await renderFilledHook();
    await act(async () => result.current.sendReport());
    await waitFor(() => expect(result.current.outcome).toBe('unknown_failure'));
  });
});

describe('useReportTag guards', () => {
  it('sends once for a double tap', async () => {
    let resolveReport: (value: ReportTagResult) => void = () => undefined;
    const reportTag = jest.fn(
      () => new Promise<ReportTagResult>((resolve) => (resolveReport = resolve)),
    );
    useClient(reportTag);
    const { result } = await renderFilledHook();
    await act(async () => {
      result.current.sendReport();
      result.current.sendReport();
    });
    await waitFor(() => expect(reportTag).toHaveBeenCalledTimes(1));
    expect(result.current.isSending).toBe(true);
    await act(async () => result.current.backToForm());
    expect(result.current.phase).toBe('sending');
    await act(async () => resolveReport({ status: 'reported' }));
    expect(result.current.outcome).toBe('reported');
  });

  it('aborts the request on unmount and drops the late result', async () => {
    let capturedSignal: AbortSignal | undefined;
    const reportTag = jest.fn(
      (_request: ReportTagRequest, _credentials: unknown, signal?: AbortSignal) => {
        capturedSignal = signal;
        return new Promise<ReportTagResult>((_resolve, reject) =>
          signal?.addEventListener('abort', () => reject(new RequestCancelledError('reportTag'))),
        );
      },
    );
    useClient(reportTag);
    const { result, unmount } = await renderFilledHook();
    await act(async () => result.current.sendReport());
    await waitFor(() => expect(reportTag).toHaveBeenCalled());
    await unmount();
    expect(capturedSignal?.aborted).toBe(true);
    expect(wipeDeviceMock).not.toHaveBeenCalled();
  });
});

describe('useReportTag against the FakeApiClient', () => {
  it('sends only inventory_number and reason, reports then reports again', async () => {
    const fakeClient = new FakeApiClient();
    const reportTagSpy = jest.spyOn(fakeClient, 'reportTag');
    getSharedApiClientMock.mockReturnValue(fakeClient);
    const spies = logSpies();

    const { result } = await renderFilledHook();
    await act(async () => result.current.sendReport());
    await waitFor(() => expect(result.current.outcome).toBe('reported'));
    expect(Object.keys(reportTagSpy.mock.calls[0][0]).sort()).toEqual([
      'inventoryNumber',
      'reason',
    ]);
    expect(reportTagSpy.mock.calls[0][0]).toEqual({
      inventoryNumber: NORMALIZED_NUMBER,
      reason: 'lost',
    });

    await act(async () => result.current.tryAgain());
    await act(async () => result.current.sendReport());
    await waitFor(() => expect(result.current.outcome).toBe('already_reported'));
    expectNothingLoggedWithNumber(spies);
  });

  it.each([
    ['TM-00000404', 'tag_not_found'],
    ['TM-00000409', 'tag_conflict'],
    ['TM-00000422', 'invalid_number'],
    ['TM-00000503', 'may_have_been_received'],
  ] as const)('fixture %s gives %s without logging the number', async (fixture, expected) => {
    getSharedApiClientMock.mockReturnValue(new FakeApiClient());
    const spies = logSpies();
    const { result } = await renderHook(() => useReportTag());
    await act(async () => {
      result.current.updateInventoryNumberText(fixture);
      result.current.selectReason('damaged');
    });
    await act(async () => result.current.continueToConfirm());
    await act(async () => result.current.sendReport());
    await waitFor(() => expect(result.current.outcome).toBe(expected));
    const serialisedCalls = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    expect(serialisedCalls).not.toContain(fixture);
    expect(spies[2]).toHaveBeenCalledWith('report_tag.outcome', { outcome: expected });
  });

  it('offline scenario gives the not-sent result', async () => {
    updateFakeApiScenario({ isNetworkOffline: true });
    getSharedApiClientMock.mockReturnValue(new FakeApiClient());
    const { result } = await renderFilledHook();
    await act(async () => result.current.sendReport());
    await waitFor(() => expect(result.current.outcome).toBe('not_sent_offline'));
  });

  it('a revoked-device scenario wipes and logs no number', async () => {
    updateFakeApiScenario({ isDeviceRevoked: true });
    getSharedApiClientMock.mockReturnValue(new FakeApiClient());
    const spies = logSpies();
    const { result } = await renderFilledHook();
    await act(async () => result.current.sendReport());
    await waitFor(() => expect(wipeDeviceMock).toHaveBeenCalledWith('revoked'));
    expectNothingLoggedWithNumber(spies);
  });
});
