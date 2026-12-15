import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import {
  createApiClient,
  getSharedApiClient,
  resetSharedApiClientForTests,
} from '../../src/api/createApiClient';
import { FakeApiClient } from '../../src/api/fake/FakeApiClient';
import { HttpApiClient } from '../../src/api/HttpApiClient';
import {
  DEMO_AUTHENTICATOR_SENTINEL,
  fakeDeviceAuthenticator,
} from '../../src/session/fake/FakeDeviceAuthenticator';

// Keys are set and deleted in place: Expo's babel transform reads EXPO_PUBLIC_* through the
// original process.env object, so replacing the object would not be seen.
const originalDemoMode = process.env.EXPO_PUBLIC_DEMO_MODE;
const originalApiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;

function restoreEnvironmentKey(
  key: 'EXPO_PUBLIC_DEMO_MODE' | 'EXPO_PUBLIC_API_BASE_URL',
  value?: string,
) {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

afterEach(() => {
  resetSharedApiClientForTests();
  restoreEnvironmentKey('EXPO_PUBLIC_DEMO_MODE', originalDemoMode);
  restoreEnvironmentKey('EXPO_PUBLIC_API_BASE_URL', originalApiBaseUrl);
});

describe('createApiClient', () => {
  it('returns the fake only when EXPO_PUBLIC_DEMO_MODE is exactly "1"', () => {
    process.env.EXPO_PUBLIC_DEMO_MODE = '1';
    delete process.env.EXPO_PUBLIC_API_BASE_URL;

    expect(createApiClient()).toBeInstanceOf(FakeApiClient);
  });

  it.each([undefined, '', '0', 'true', ' 1'])(
    'returns the HTTP client when EXPO_PUBLIC_DEMO_MODE is %p',
    (demoModeValue) => {
      restoreEnvironmentKey('EXPO_PUBLIC_DEMO_MODE', demoModeValue);
      process.env.EXPO_PUBLIC_API_BASE_URL = 'https://tags.example.test';

      const apiClient = createApiClient();

      expect(apiClient).toBeInstanceOf(HttpApiClient);
      expect(apiClient).not.toBeInstanceOf(FakeApiClient);
    },
  );

  it.each([undefined, '', '   '])(
    'fails fast outside demo mode when EXPO_PUBLIC_API_BASE_URL is %p',
    (apiBaseUrl) => {
      delete process.env.EXPO_PUBLIC_DEMO_MODE;
      restoreEnvironmentKey('EXPO_PUBLIC_API_BASE_URL', apiBaseUrl);

      expect(() => createApiClient()).toThrow(/EXPO_PUBLIC_API_BASE_URL is not set/);
    },
  );

  it('fails fast on a malformed EXPO_PUBLIC_API_BASE_URL', () => {
    delete process.env.EXPO_PUBLIC_DEMO_MODE;
    process.env.EXPO_PUBLIC_API_BASE_URL = 'tags.example.test';

    expect(() => createApiClient()).toThrow(/API base URL/);
  });
});

describe('getSharedApiClient', () => {
  it('creates one client and reuses it for every later call', () => {
    delete process.env.EXPO_PUBLIC_DEMO_MODE;
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://tags.example.test';

    const firstApiClient = getSharedApiClient();

    expect(firstApiClient).toBeInstanceOf(HttpApiClient);
    expect(getSharedApiClient()).toBe(firstApiClient);
  });

  it('keeps the demo gate: the shared client is the fake only in demo mode', () => {
    process.env.EXPO_PUBLIC_DEMO_MODE = '1';

    expect(getSharedApiClient()).toBeInstanceOf(FakeApiClient);
  });

  it('fails fast without a base URL and retries creation on the next call', () => {
    delete process.env.EXPO_PUBLIC_DEMO_MODE;
    delete process.env.EXPO_PUBLIC_API_BASE_URL;

    expect(() => getSharedApiClient()).toThrow(/EXPO_PUBLIC_API_BASE_URL is not set/);

    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://tags.example.test';
    expect(getSharedApiClient()).toBeInstanceOf(HttpApiClient);
  });

  it('returns a new client after the test reset', () => {
    delete process.env.EXPO_PUBLIC_DEMO_MODE;
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://tags.example.test';
    const firstApiClient = getSharedApiClient();

    resetSharedApiClientForTests();

    expect(getSharedApiClient()).not.toBe(firstApiClient);
  });
});

describe('demo code isolation', () => {
  const mobileDirectory = join(__dirname, '..', '..');

  function listSourceFiles(directory: string): string[] {
    return readdirSync(directory).flatMap((entryName) => {
      const entryPath = join(directory, entryName);
      if (statSync(entryPath).isDirectory()) return listSourceFiles(entryPath);
      return /\.tsx?$/.test(entryName) ? [entryPath] : [];
    });
  }

  it('keeps the fake authenticator sentinel in sync with scripts/check-no-demo-in-prod.sh', () => {
    const bundleCheckScript = readFileSync(
      join(mobileDirectory, 'scripts', 'check-no-demo-in-prod.sh'),
      'utf8',
    );
    const probeEntrySource = readFileSync(
      join(mobileDirectory, 'scripts', 'bundle-check', 'demoGateProbeEntry.ts'),
      'utf8',
    );

    expect(DEMO_AUTHENTICATOR_SENTINEL).toBe('TMT_DEMO_AUTHENTICATOR_SENTINEL');
    expect(fakeDeviceAuthenticator.demoAuthenticatorSentinel).toBe(DEMO_AUTHENTICATOR_SENTINEL);
    expect(bundleCheckScript).toContain(
      `DEMO_AUTHENTICATOR_SENTINEL='${DEMO_AUTHENTICATOR_SENTINEL}'`,
    );
    expect(probeEntrySource).toContain('getDeviceAuthenticator');
  });

  it('never imports fake API code at top level from app or src (outside src/api/fake)', () => {
    const fakeDirectory = join(mobileDirectory, 'src', 'api', 'fake');
    const offendingFiles = [join(mobileDirectory, 'app'), join(mobileDirectory, 'src')]
      .flatMap(listSourceFiles)
      .filter((filePath) => !filePath.startsWith(fakeDirectory))
      .filter((filePath) =>
        /^\s*(import|export)\b[^;]*from\s+['"][^'"]*\/fake\//m.test(readFileSync(filePath, 'utf8')),
      )
      .map((filePath) => relative(mobileDirectory, filePath));

    expect(offendingFiles).toEqual([]);
  });
});
