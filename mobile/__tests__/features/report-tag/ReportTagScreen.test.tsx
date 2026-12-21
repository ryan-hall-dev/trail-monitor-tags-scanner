import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';

import type { ApiClient, ReportTagResult } from '../../../src/api/ApiClient';
import { getSharedApiClient } from '../../../src/api/createApiClient';
import {
  ClubInactiveError,
  ContractError,
  NetworkError,
  TagConflictError,
  TagNotFoundError,
} from '../../../src/api/errors';
import { ReportTagScreen } from '../../../src/features/report-tag/ReportTagScreen';
import { getAuthenticationCredentials, wipeDevice } from '../../../src/session/deviceSession';
import { COLOR_SCHEMES, renderWithTheme } from '../../components/renderWithTheme';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
}));
jest.mock('../../../src/api/createApiClient', () => ({ getSharedApiClient: jest.fn() }));
jest.mock('../../../src/session/deviceSession', () => ({
  getAuthenticationCredentials: jest.fn(),
  wipeDevice: jest.fn(),
}));
jest.mock('../../../src/session/appLock', () => ({ recordAppActivity: jest.fn() }));

const reportTagMock = jest.fn<Promise<ReportTagResult>, unknown[]>();

beforeEach(() => {
  jest.clearAllMocks();
  const unused = jest.fn();
  jest.mocked(getSharedApiClient).mockReturnValue({
    activateDevice: unused,
    lookupTag: unused,
    downloadRoster: unused,
    reportTag: reportTagMock,
  } as unknown as ApiClient);
  jest.mocked(getAuthenticationCredentials).mockResolvedValue({
    scannerUuid: 'u',
    authenticationToken: 't',
  });
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
});

async function fillForm(numberText = 'tm-00000005', reasonTestId = 'report-tag-reason-damaged') {
  await fireEvent.changeText(screen.getByTestId('report-tag-number-input'), numberText);
  await fireEvent.press(screen.getByTestId(reasonTestId));
}

async function goToConfirm() {
  await fillForm();
  await fireEvent.press(screen.getByTestId('report-tag-continue-button'));
  await screen.findByTestId('report-tag-confirm');
}

describe.each(COLOR_SCHEMES)('ReportTagScreen (%s)', (colorScheme) => {
  it('starts on the form with no reason preselected and Continue disabled', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    expect(
      screen.getByText('Rider not in the roster? Let them continue and contact Trail Monitor.'),
    ).toBeTruthy();
    for (const reasonLabel of ['Damaged', 'Lost', 'Stolen']) {
      expect(
        screen.getByRole('radio', { name: reasonLabel }).props.accessibilityState.selected,
      ).toBe(false);
    }
    expect(screen.getByTestId('report-tag-continue-button').props.accessibilityState.disabled).toBe(
      true,
    );
  });

  it('shows the inline error after blur, keeps the typed value, and enables Continue when valid', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    const numberInput = screen.getByTestId('report-tag-number-input');
    await fireEvent.changeText(numberInput, 'abc');
    expect(screen.queryByTestId('report-tag-number-error')).toBeNull();
    await fireEvent(numberInput, 'blur');
    expect(screen.getByTestId('report-tag-number-error')).toBeTruthy();
    expect(numberInput.props.value).toBe('abc');
    await fillForm();
    expect(screen.queryByTestId('report-tag-number-error')).toBeNull();
    expect(screen.getByTestId('report-tag-continue-button').props.accessibilityState.disabled).toBe(
      false,
    );
  });

  it('confirm shows the number and reason, then Back returns to the filled form', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await goToConfirm();
    expect(screen.getByText('TM-00000005')).toBeTruthy();
    expect(screen.getByText('Damaged')).toBeTruthy();
    expect(
      screen.getByText('This revokes the tag now. The rider needs a replacement.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId('report-tag-back-button'));
    expect(screen.getByTestId('report-tag-number-input').props.value).toBe('tm-00000005');
  });

  it('shows the success result, then Done leaves', async () => {
    reportTagMock.mockResolvedValue({ status: 'reported' });
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await goToConfirm();
    await fireEvent.press(screen.getByTestId('report-tag-send-button'));
    await screen.findByTestId('report-tag-result');
    expect(screen.getByText('Tag reported')).toBeTruthy();
    expect(screen.getByText('The tag is now blocked. The rider needs a replacement.')).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('report-tag-done-button'));
    expect(router.back).toHaveBeenCalled();
  });

  it('shows already reported as a success', async () => {
    reportTagMock.mockResolvedValue({ status: 'already_reported' });
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await goToConfirm();
    await fireEvent.press(screen.getByTestId('report-tag-send-button'));
    expect(await screen.findByText('Already reported')).toBeTruthy();
  });

  it('shows the offline failure with Try again back to confirm, never claiming a block', async () => {
    reportTagMock.mockRejectedValue(new NetworkError('reportTag', 'connection_failed'));
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await goToConfirm();
    await fireEvent.press(screen.getByTestId('report-tag-send-button'));
    expect(await screen.findByText('Report not sent. Connect and try again.')).toBeTruthy();
    expect(screen.queryByText(/blocked/)).toBeNull();
    await fireEvent.press(screen.getByTestId('report-tag-try-again-button'));
    expect(screen.getByTestId('report-tag-confirm')).toBeTruthy();
  });

  it('shows the combined 409 message', async () => {
    reportTagMock.mockRejectedValue(new TagConflictError(409));
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await goToConfirm();
    await fireEvent.press(screen.getByTestId('report-tag-send-button'));
    expect(
      await screen.findByText(
        'This tag was already replaced, or already reported with a different reason. Contact the platform admin.',
      ),
    ).toBeTruthy();
  });

  it('disables Send and Back while pending and sends once for two taps', async () => {
    let resolveReport: (value: ReportTagResult) => void = () => undefined;
    reportTagMock.mockImplementation(() => new Promise((resolve) => (resolveReport = resolve)));
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await goToConfirm();
    const sendButton = screen.getByTestId('report-tag-send-button');
    await fireEvent.press(sendButton);
    await fireEvent.press(sendButton);
    await waitFor(() => expect(reportTagMock).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('report-tag-send-button').props.accessibilityState).toMatchObject({
      disabled: true,
      busy: true,
    });
    expect(screen.getByTestId('report-tag-back-button').props.accessibilityState.disabled).toBe(
      true,
    );
    await act(async () => resolveReport({ status: 'reported' }));
    expect(await screen.findByTestId('report-tag-result')).toBeTruthy();
  });

  async function sendAndFail(error: Error) {
    reportTagMock.mockRejectedValue(error);
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await goToConfirm();
    await fireEvent.press(screen.getByTestId('report-tag-send-button'));
    await screen.findByTestId('report-tag-result');
  }

  it('announces the consequence line when the confirm step appears', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await goToConfirm();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      'This revokes the tag now. The rider needs a replacement.',
    );
  });

  it('shows the rate limited text with Try again and Close', async () => {
    await sendAndFail(new NetworkError('reportTag', 'rate_limited'));
    expect(screen.getByText('Too many attempts. Try again shortly.')).toBeTruthy();
    expect(screen.getByTestId('report-tag-try-again-button')).toBeTruthy();
    expect(screen.getByTestId('report-tag-close-button')).toBeTruthy();
    expect(screen.queryByTestId('report-tag-edit-number-button')).toBeNull();
  });

  it.each([
    ['invalid number', new ContractError('reportTag', 'unexpected_status', { httpStatus: 422 })],
    ['tag not found', new TagNotFoundError(404)],
  ])('%s offers Edit number (no Try again) that keeps the number and reason', async (_l, error) => {
    await sendAndFail(error);
    expect(screen.queryByTestId('report-tag-try-again-button')).toBeNull();
    expect(screen.getByText('Close')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('report-tag-edit-number-button'));
    expect(screen.getByTestId('report-tag-number-input').props.value).toBe('tm-00000005');
    expect(screen.getByTestId('report-tag-reason-damaged').props.accessibilityState.selected).toBe(
      true,
    );
  });

  it('shows the invalid number text', async () => {
    await sendAndFail(new ContractError('reportTag', 'unexpected_status', { httpStatus: 422 }));
    expect(
      screen.getByText(
        'The platform did not accept this inventory number. Check the number on the tag.',
      ),
    ).toBeTruthy();
  });

  it.each([
    ['conflict', new TagConflictError(409)],
    ['no active clubs', new ClubInactiveError('reportTag', 403)],
  ])('%s offers only Close, which leaves', async (_l, error) => {
    await sendAndFail(error);
    expect(screen.queryByTestId('report-tag-try-again-button')).toBeNull();
    expect(screen.queryByTestId('report-tag-edit-number-button')).toBeNull();
    await fireEvent.press(screen.getByTestId('report-tag-close-button'));
    expect(router.back).toHaveBeenCalled();
  });

  it.each([
    ['403', new ClubInactiveError('reportTag', 403)],
    ['404', new TagNotFoundError(404)],
    ['409', new TagConflictError(409)],
    ['422', new ContractError('reportTag', 'unexpected_status', { httpStatus: 422 })],
  ])('%s never wipes the device', async (_l, error) => {
    await sendAndFail(error);
    expect(wipeDevice).not.toHaveBeenCalled();
  });

  it('Cancel on the form leaves the screen', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await fireEvent.press(screen.getByTestId('report-tag-cancel-button'));
    expect(router.back).toHaveBeenCalled();
  });
});
