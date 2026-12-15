import { act, fireEvent, screen } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import {
  LOCK_SCREEN_TITLE,
  LockScreen,
  UNLOCK_FAILED_MESSAGE,
  UNLOCK_PROMPT_REASON,
} from '../../../src/features/settings/LockScreen';
import { startAppLock, stopAppLock, unlockApp } from '../../../src/session/appLock';
import type { AppStateSource } from '../../../src/session/lockController';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
} from '../../../src/session/sessionStore';
import { hydrateAppSettingsFromStorage } from '../../../src/settings/settingsStore';
import { localAuthenticationMock } from '../../../test-support/localAuthenticationMock';
import { COLOR_SCHEMES, renderWithTheme } from '../../components/renderWithTheme';

jest.mock('../../../src/session/appLock', () => ({
  ...jest.requireActual('../../../src/session/appLock'),
  unlockApp: jest.fn(),
}));

const unlockAppMock = jest.mocked(unlockApp);
const actualAppLock = jest.requireActual<typeof import('../../../src/session/appLock')>(
  '../../../src/session/appLock',
);

function createDeferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

/** Replaces the store's setLocked with a spy (still calling the real one). */
function spyOnSetLocked() {
  const originalSetLocked = getSessionState().setLocked;
  const setLockedSpy = jest.fn((isLocked: boolean) => originalSetLocked(isLocked));
  sessionStore.setState({ setLocked: setLockedSpy });
  return setLockedSpy;
}

const originalCurrentStateDescriptor = Object.getOwnPropertyDescriptor(AppState, 'currentState');

/** Sets AppState.currentState and captures the 'change' listener the screen registers. */
function captureAppStateChangeListener(currentAppState: AppStateStatus) {
  Object.defineProperty(AppState, 'currentState', { value: currentAppState, configurable: true });
  const captured: { listener?: (nextAppState: AppStateStatus) => void } = {};
  const removeSubscription = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_eventType, listener) => {
    captured.listener = listener as (nextAppState: AppStateStatus) => void;
    return { remove: removeSubscription };
  });
  return { captured, removeSubscription };
}

afterEach(() => {
  if (originalCurrentStateDescriptor !== undefined) {
    Object.defineProperty(AppState, 'currentState', originalCurrentStateDescriptor);
  }
});

beforeEach(() => {
  jest.restoreAllMocks();
  unlockAppMock.mockReset();
  resetSessionStoreForTests();
  hydrateAppSettingsFromStorage();
  sessionStore.setState({ activationState: 'activated', isPasscodeSet: true, isLocked: true });
});

describe('LockScreen', () => {
  it.each(COLOR_SCHEMES)('shows the lock message and Unlock in %s', async (colorScheme) => {
    unlockAppMock.mockResolvedValue(false);
    await renderWithTheme(<LockScreen />, colorScheme);
    expect(screen.getByRole('header', { name: LOCK_SCREEN_TITLE })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Unlock' })).toBeOnTheScreen();
    expect(screen.getByRole('image', { name: 'Trail Monitor Tags' })).toBeOnTheScreen();
  });

  it('prompts once by itself on appear, and not again when it re-renders', async () => {
    unlockAppMock.mockResolvedValue(false);
    await renderWithTheme(<LockScreen />, 'light');
    expect(unlockAppMock).toHaveBeenCalledTimes(1);
    expect(unlockAppMock).toHaveBeenCalledWith(UNLOCK_PROMPT_REASON);

    // The failed prompt re-renders the screen with the retry message.
    expect(await screen.findByRole('alert', { name: UNLOCK_FAILED_MESSAGE })).toBeOnTheScreen();
    expect(unlockAppMock).toHaveBeenCalledTimes(1);
  });

  it('shows the button as busy while the prompt is up', async () => {
    const unlockAnswer = createDeferred<boolean>();
    unlockAppMock.mockReturnValue(unlockAnswer.promise);
    await renderWithTheme(<LockScreen />, 'light');
    expect(screen.getByRole('button', { name: 'Unlock' })).toBeBusy();

    await act(async () => unlockAnswer.resolve(false));
    expect(screen.getByRole('button', { name: 'Unlock' })).not.toBeBusy();
  });

  it('shows a retry message after a failed or cancelled prompt, and retries on Unlock', async () => {
    unlockAppMock.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
    await renderWithTheme(<LockScreen />, 'light');
    expect(await screen.findByRole('alert', { name: UNLOCK_FAILED_MESSAGE })).toBeOnTheScreen();
    expect(unlockAppMock).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Unlock' }));
    expect(unlockAppMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('alert', { name: UNLOCK_FAILED_MESSAGE })).toBeOnTheScreen();
  });

  it('stays locked with a retry when the unlock throws', async () => {
    unlockAppMock.mockRejectedValue(new Error('App lock is not started'));
    await renderWithTheme(<LockScreen />, 'light');
    expect(await screen.findByRole('alert', { name: UNLOCK_FAILED_MESSAGE })).toBeOnTheScreen();
    expect(getSessionState().isLocked).toBe(true);
  });

  it('never unlocks the store itself (only unlockApp may)', async () => {
    const setLockedSpy = spyOnSetLocked();
    unlockAppMock.mockResolvedValue(true);
    await renderWithTheme(<LockScreen />, 'light');
    await fireEvent.press(screen.getByRole('button', { name: 'Unlock' }));
    expect(unlockAppMock).toHaveBeenCalledTimes(2);
    expect(setLockedSpy).not.toHaveBeenCalled();
    expect(getSessionState().isLocked).toBe(true);
  });

  it('waits for the app to return to the foreground before prompting', async () => {
    unlockAppMock.mockResolvedValue(false);
    const { captured, removeSubscription } = captureAppStateChangeListener('background');
    const { unmount } = await renderWithTheme(<LockScreen />, 'light');
    expect(unlockAppMock).not.toHaveBeenCalled();

    await act(async () => captured.listener?.('inactive'));
    expect(unlockAppMock).not.toHaveBeenCalled();

    await act(async () => captured.listener?.('active'));
    await act(async () => captured.listener?.('background'));
    await act(async () => captured.listener?.('active'));
    expect(unlockAppMock).toHaveBeenCalledTimes(1);

    await act(async () => unmount());
    expect(removeSubscription).toHaveBeenCalledTimes(1);
  });

  it('shows no personal data', async () => {
    unlockAppMock.mockResolvedValue(false);
    sessionStore.setState({
      clubName: 'Pine Ridge Club',
      scannerUuid: 'abcdef12-3456-7890-abcd-ef1234567890',
    });
    await renderWithTheme(<LockScreen />, 'light');
    expect(screen.queryByText(/Pine Ridge Club/)).toBeNull();
    expect(screen.queryByText(/abcdef12/)).toBeNull();
  });
});

describe('LockScreen with the real app lock', () => {
  const fakeAppStateSource: AppStateSource = {
    getCurrentState: () => 'active',
    addChangeListener: () => ({ remove: () => undefined }),
  };

  beforeEach(() => {
    unlockAppMock.mockImplementation(actualAppLock.unlockApp);
    startAppLock({ appStateSource: fakeAppStateSource });
  });

  afterEach(() => stopAppLock());

  it('stays locked after a cancelled prompt and unlocks after a successful retry', async () => {
    localAuthenticationMock.set({
      authenticationResults: [{ success: false, error: 'user_cancel' }, { success: true }],
    });
    await renderWithTheme(<LockScreen />, 'light');
    expect(await screen.findByRole('alert', { name: UNLOCK_FAILED_MESSAGE })).toBeOnTheScreen();
    expect(getSessionState().isLocked).toBe(true);
    expect(localAuthenticationMock.getAuthenticateAsyncCalls()).toHaveLength(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Unlock' }));
    expect(localAuthenticationMock.getAuthenticateAsyncCalls()).toHaveLength(2);
    expect(getSessionState().isLocked).toBe(false);
  });
});
