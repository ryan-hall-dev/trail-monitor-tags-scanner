import { act, render, renderHook, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Text } from 'react-native';

import {
  AppShellProvider,
  useAppStartup,
  useMidnightResetSubscription,
  useRosterSync,
} from '../../src/app-shell/AppShellProvider';
import { startAppLifecycle, type AppLifecycleOptions } from '../../src/app-shell/appLifecycle';
import { resetSharedApiClientForTests } from '../../src/api/createApiClient';
import { resetDeviceSessionForTests } from '../../src/session/deviceSession';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
} from '../../src/session/sessionStore';
import { clearBefore } from '../../src/storage/historyRepository';
import { saveDeviceCredentials } from '../../src/storage/secureCredentials';

jest.mock('../../src/app-shell/appLifecycle', () => ({ startAppLifecycle: jest.fn() }));
jest.mock('../../src/storage/historyRepository', () => ({ clearBefore: jest.fn() }));

const startAppLifecycleMock = jest.mocked(startAppLifecycle);
const clearBeforeMock = jest.mocked(clearBefore);
const stopAppLifecycleMock = jest.fn();
const retryStartupMock = jest.fn();
let latestLifecycleOptions: AppLifecycleOptions | null = null;

const originalApiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;

function wrapper({ children }: { children: ReactNode }) {
  return <AppShellProvider>{children}</AppShellProvider>;
}

function getLifecycleOptions(): AppLifecycleOptions {
  if (latestLifecycleOptions === null) throw new Error('The lifecycle was not started.');
  return latestLifecycleOptions;
}

beforeEach(() => {
  jest.clearAllMocks();
  resetSessionStoreForTests();
  resetDeviceSessionForTests();
  resetSharedApiClientForTests();
  latestLifecycleOptions = null;
  startAppLifecycleMock.mockImplementation((options) => {
    latestLifecycleOptions = options;
    return { retryStartup: retryStartupMock, stop: stopAppLifecycleMock };
  });
  clearBeforeMock.mockResolvedValue(undefined);
});

afterEach(() => {
  // Never replace process.env itself (Expo inlines its keys); restore the one key.
  if (originalApiBaseUrl === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL;
  else process.env.EXPO_PUBLIC_API_BASE_URL = originalApiBaseUrl;
});

describe('AppShellProvider', () => {
  it('runs the lifecycle with the same roster sync controller that useRosterSync returns', async () => {
    const { result } = await renderHook(() => useRosterSync(), { wrapper });
    expect(startAppLifecycleMock).toHaveBeenCalledTimes(1);
    expect(getLifecycleOptions().rosterSync).toBe(result.current);
  });

  it('stops the lifecycle on unmount', async () => {
    const { unmount } = await renderHook(() => useRosterSync(), { wrapper });
    await act(async () => unmount());
    expect(stopAppLifecycleMock).toHaveBeenCalledTimes(1);
  });

  it('reports the startup status and forwards a retry', async () => {
    const { result } = await renderHook(() => useAppStartup(), { wrapper });
    expect(result.current.startupStatus).toBe('starting');

    await act(async () => getLifecycleOptions().onStartupStatusChange('failed'));
    expect(result.current.startupStatus).toBe('failed');

    result.current.retryStartup();
    expect(retryStartupMock).toHaveBeenCalledTimes(1);
  });

  it('notifies midnight reset subscribers after history was cleared, until they unmount', async () => {
    const onHistoryCleared = jest.fn();
    const { unmount } = await renderHook(() => useMidnightResetSubscription(onHistoryCleared), {
      wrapper,
    });

    await act(() => getLifecycleOptions().midnightReset.runNow());
    expect(clearBeforeMock).toHaveBeenCalledTimes(1);
    expect(onHistoryCleared).toHaveBeenCalledTimes(1);

    await act(async () => unmount());
    await getLifecycleOptions().midnightReset.runNow();
    expect(onHistoryCleared).toHaveBeenCalledTimes(1);
  });

  it('throws when a hook is used outside the provider', async () => {
    await expect(renderHook(() => useRosterSync())).rejects.toThrow(
      'useRosterSync() must be used inside <AppShellProvider>.',
    );
  });

  it('renders its children', async () => {
    await render(
      <AppShellProvider>
        <Text>Child screen</Text>
      </AppShellProvider>,
    );
    expect(screen.getByText('Child screen')).toBeOnTheScreen();
  });
});

describe('roster sync without an API base URL (non-demo dev build)', () => {
  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
  });

  it('boots: creating the controller does not need the API client', async () => {
    const { result } = await renderHook(() => useRosterSync(), { wrapper });
    sessionStore.setState({ activationState: 'not_activated' });
    await expect(result.current.syncNow('manual')).resolves.toBe('skipped_not_activated');
  });

  it('fails the sync (not the app) once an API call is actually needed', async () => {
    await saveDeviceCredentials({ scannerUuid: 'scanner-1', authenticationToken: 'token-1' });
    sessionStore.setState({ activationState: 'activated' });
    const { result } = await renderHook(() => useRosterSync(), { wrapper });

    await expect(result.current.syncNow('manual')).resolves.toBe('failed');
    expect(getSessionState().rosterSyncStatus).toMatchObject({
      state: 'error',
      lastErrorKind: 'Error',
    });
  });
});
