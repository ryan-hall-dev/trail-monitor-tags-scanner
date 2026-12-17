import type { ConfigContext } from 'expo/config';

import createAppConfig from '../../app.config';

const CONFIG_ENVIRONMENT_KEYS = [
  'APP_VARIANT',
  'EXPO_PUBLIC_DEMO_MODE',
  'EXPO_PUBLIC_API_BASE_URL',
  'APPLE_TEAM_ID',
  'IOS_BUILD_NUMBER',
] as const;
type ConfigEnvironment = Partial<Record<(typeof CONFIG_ENVIRONMENT_KEYS)[number], string>>;

const PRODUCTION_ENVIRONMENT: ConfigEnvironment = {
  APP_VARIANT: 'production',
  APPLE_TEAM_ID: 'TESTTEAM00',
  IOS_BUILD_NUMBER: '42',
  EXPO_PUBLIC_API_BASE_URL: 'https://api.example.test',
};

const originalConfigEnvironment: ConfigEnvironment = Object.fromEntries(
  CONFIG_ENVIRONMENT_KEYS.map((key) => [key, process.env[key]]),
);

// process.env is mutated in place, never replaced: Expo's babel preset reads EXPO_PUBLIC_*
// through a module that captured the original process.env object. Every key not given is unset.
function applyConfigEnvironment(environment: ConfigEnvironment) {
  for (const key of CONFIG_ENVIRONMENT_KEYS) {
    const value = environment[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

function buildConfigForEnvironment(environment: ConfigEnvironment) {
  applyConfigEnvironment(environment);
  return createAppConfig({ config: {} } as ConfigContext);
}

afterEach(() => {
  applyConfigEnvironment(originalConfigEnvironment);
});

describe('app.config.ts', () => {
  it.each([
    ['development', undefined, 'trailmonitortags-dev', 'com.trailmonitortags.scanner.dev'],
    ['e2e', '1', 'trailmonitortags-demo', 'com.trailmonitortags.scanner.demo'],
  ])(
    '%s uses its own URL scheme and bundle ID and needs no release env',
    (appVariant, demoMode, expectedUrlScheme, expectedBundleIdentifier) => {
      const appConfig = buildConfigForEnvironment({
        APP_VARIANT: appVariant,
        EXPO_PUBLIC_DEMO_MODE: demoMode,
      });
      expect(appConfig.scheme).toBe(expectedUrlScheme);
      expect(appConfig.ios?.bundleIdentifier).toBe(expectedBundleIdentifier);
      expect(appConfig.ios?.buildNumber).toBeUndefined();
      expect(appConfig.ios?.appleTeamId).toBeUndefined();
    },
  );

  it('production uses its own URL scheme, bundle ID, build number and team', () => {
    const appConfig = buildConfigForEnvironment(PRODUCTION_ENVIRONMENT);
    expect(appConfig.scheme).toBe('trailmonitortags');
    expect(appConfig.ios?.bundleIdentifier).toBe('com.trailmonitortags.scanner');
    expect(appConfig.ios?.buildNumber).toBe('42');
    expect(appConfig.ios?.appleTeamId).toBe('TESTTEAM00');
  });

  it('refuses a production config with demo mode on', () => {
    expect(() =>
      buildConfigForEnvironment({ ...PRODUCTION_ENVIRONMENT, EXPO_PUBLIC_DEMO_MODE: '1' }),
    ).toThrow(/not allowed/);
  });

  it.each(['APPLE_TEAM_ID', 'IOS_BUILD_NUMBER', 'EXPO_PUBLIC_API_BASE_URL'] as const)(
    'refuses a production config without %s',
    (variableName) => {
      expect(() =>
        buildConfigForEnvironment({ ...PRODUCTION_ENVIRONMENT, [variableName]: undefined }),
      ).toThrow(variableName);
    },
  );

  it('refuses a production config with an invalid build number', () => {
    expect(() =>
      buildConfigForEnvironment({ ...PRODUCTION_ENVIRONMENT, IOS_BUILD_NUMBER: '007' }),
    ).toThrow(/IOS_BUILD_NUMBER/);
  });

  describe('privacy manifest', () => {
    const expectedCollectedDataTypes = [
      'NSPrivacyCollectedDataTypeDeviceID',
      'NSPrivacyCollectedDataTypeName',
      'NSPrivacyCollectedDataTypePhoneNumber',
    ].map((collectedDataType) => ({
      NSPrivacyCollectedDataType: collectedDataType,
      NSPrivacyCollectedDataTypeLinked: true,
      NSPrivacyCollectedDataTypeTracking: false,
      NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
    }));

    it.each([
      ['production', PRODUCTION_ENVIRONMENT],
      ['development', { APP_VARIANT: 'development' }],
      ['e2e', { APP_VARIANT: 'e2e', EXPO_PUBLIC_DEMO_MODE: '1' }],
    ] as const)('%s declares device ID, name and phone number for app functionality', (_, env) => {
      const appConfig = buildConfigForEnvironment(env);
      expect(appConfig.ios?.privacyManifests).toEqual({
        NSPrivacyCollectedDataTypes: expectedCollectedDataTypes,
      });
    });
  });

  it('does not set ITSAppUsesNonExemptEncryption', () => {
    const appConfig = buildConfigForEnvironment(PRODUCTION_ENVIRONMENT);
    expect(appConfig.ios?.infoPlist).not.toHaveProperty('ITSAppUsesNonExemptEncryption');
  });
});
