import type { ConfigContext } from 'expo/config';

import createAppConfig from '../../app.config';
import {
  assertDemoModeMatchesAppVariant,
  buildIosInfoPlist,
  getAppVariantIdentity,
  parseAppVariant,
  type AppVariant,
} from '../../config/buildConfig';

const LOCKED_DOWN_APP_TRANSPORT_SECURITY = {
  NSAppTransportSecurity: { NSAllowsArbitraryLoads: false, NSAllowsLocalNetworking: false },
};
const DEVELOPMENT_APP_TRANSPORT_SECURITY = {
  NSAppTransportSecurity: { NSAllowsArbitraryLoads: false, NSAllowsLocalNetworking: true },
};

describe('parseAppVariant', () => {
  it.each([
    [undefined, 'development'],
    ['', 'development'],
    ['development', 'development'],
    ['e2e', 'e2e'],
    ['production', 'production'],
  ])('parses %p as %p', (rawAppVariant, expectedVariant) => {
    expect(parseAppVariant(rawAppVariant)).toBe(expectedVariant);
  });

  it('rejects unknown variants', () => {
    expect(() => parseAppVariant('prod')).toThrow(/Unknown APP_VARIANT/);
  });
});

describe('getAppVariantIdentity', () => {
  it.each([
    ['production', 'com.trailmonitortags.scanner', 'Trail Monitor Tags', 'trailmonitortags'],
    ['development', 'com.trailmonitortags.scanner.dev', 'TMT Dev', 'trailmonitortags-dev'],
    ['e2e', 'com.trailmonitortags.scanner.demo', 'TMT Demo', 'trailmonitortags-demo'],
  ] as const)(
    '%s uses bundle ID %s, name %s and scheme %s',
    (variant, expectedBundleIdentifier, expectedDisplayName, expectedUrlScheme) => {
      const identity = getAppVariantIdentity(variant);
      expect(identity.iosBundleIdentifier).toBe(expectedBundleIdentifier);
      expect(identity.androidPackageName).toBe(expectedBundleIdentifier);
      expect(identity.displayName).toBe(expectedDisplayName);
      expect(identity.urlScheme).toBe(expectedUrlScheme);
    },
  );

  it('gives every variant a distinct URL scheme', () => {
    const allVariants: AppVariant[] = ['development', 'e2e', 'production'];
    const urlSchemes = allVariants.map((variant) => getAppVariantIdentity(variant).urlScheme);
    expect(new Set(urlSchemes).size).toBe(allVariants.length);
  });
});

describe('assertDemoModeMatchesAppVariant', () => {
  it('refuses demo mode in production', () => {
    expect(() => assertDemoModeMatchesAppVariant('production', '1')).toThrow(/not allowed/);
  });

  it.each([undefined, '0'])('allows production with demo mode %p', (rawDemoModeValue) => {
    expect(() => assertDemoModeMatchesAppVariant('production', rawDemoModeValue)).not.toThrow();
  });

  it.each([undefined, 'true', '0'])('refuses e2e with demo mode %p', (rawDemoModeValue) => {
    expect(() => assertDemoModeMatchesAppVariant('e2e', rawDemoModeValue)).toThrow(/requires/);
  });

  it('allows e2e with demo mode on, and development either way', () => {
    expect(() => assertDemoModeMatchesAppVariant('e2e', '1')).not.toThrow();
    expect(() => assertDemoModeMatchesAppVariant('development', '1')).not.toThrow();
    expect(() => assertDemoModeMatchesAppVariant('development', undefined)).not.toThrow();
  });
});

describe('buildIosInfoPlist', () => {
  it.each([
    ['production', undefined],
    ['production', 'https://api.example.test/v1'],
    ['e2e', ''],
    ['e2e', 'https://api.example.test'],
  ] as const)('%s with %p has no ATS exceptions or arbitrary loads', (variant, apiBaseUrl) => {
    expect(buildIosInfoPlist(variant, apiBaseUrl)).toEqual(LOCKED_DOWN_APP_TRANSPORT_SECURITY);
  });

  it.each(['production', 'e2e'] as const)('%s refuses an http:// API URL', (variant) => {
    expect(() => buildIosInfoPlist(variant, 'http://api.example.test')).toThrow(/https/);
  });

  it('development without an http:// URL only allows local networking', () => {
    expect(buildIosInfoPlist('development', undefined)).toEqual(DEVELOPMENT_APP_TRANSPORT_SECURITY);
    expect(buildIosInfoPlist('development', 'https://api.example.test')).toEqual(
      DEVELOPMENT_APP_TRANSPORT_SECURITY,
    );
  });

  it('development with an http:// URL adds an exception for that host only', () => {
    expect(buildIosInfoPlist('development', ' http://dev-laptop.local:8000/api ')).toEqual({
      NSAppTransportSecurity: {
        NSAllowsArbitraryLoads: false,
        NSAllowsLocalNetworking: true,
        NSExceptionDomains: { 'dev-laptop.local': { NSExceptionAllowsInsecureHTTPLoads: true } },
      },
    });
  });

  it('rejects malformed and non-http(s) URLs', () => {
    expect(() => buildIosInfoPlist('development', 'not a url')).toThrow(/valid absolute URL/);
    expect(() => buildIosInfoPlist('development', 'ftp://files.example.test')).toThrow(/http/);
  });
});

describe('app.config.ts', () => {
  const CONFIG_ENVIRONMENT_KEYS = [
    'APP_VARIANT',
    'EXPO_PUBLIC_DEMO_MODE',
    'EXPO_PUBLIC_API_BASE_URL',
  ] as const;
  type ConfigEnvironment = Partial<Record<(typeof CONFIG_ENVIRONMENT_KEYS)[number], string>>;
  const originalConfigEnvironment: ConfigEnvironment = Object.fromEntries(
    CONFIG_ENVIRONMENT_KEYS.map((key) => [key, process.env[key]]),
  );

  // process.env is mutated in place, never replaced: Expo's babel preset reads EXPO_PUBLIC_*
  // through a module that captured the original process.env object.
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

  afterEach(() => {
    applyConfigEnvironment(originalConfigEnvironment);
  });

  function buildConfigForEnvironment(environment: ConfigEnvironment) {
    applyConfigEnvironment(environment);
    return createAppConfig({ config: {} } as ConfigContext);
  }

  it.each([
    ['development', undefined, 'trailmonitortags-dev', 'com.trailmonitortags.scanner.dev'],
    ['e2e', '1', 'trailmonitortags-demo', 'com.trailmonitortags.scanner.demo'],
    ['production', undefined, 'trailmonitortags', 'com.trailmonitortags.scanner'],
  ])(
    '%s uses its own URL scheme and bundle ID',
    (appVariant, demoMode, expectedUrlScheme, expectedBundleIdentifier) => {
      const appConfig = buildConfigForEnvironment({
        APP_VARIANT: appVariant,
        EXPO_PUBLIC_DEMO_MODE: demoMode,
      });
      expect(appConfig.scheme).toBe(expectedUrlScheme);
      expect(appConfig.ios?.bundleIdentifier).toBe(expectedBundleIdentifier);
    },
  );

  it('refuses a production config with demo mode on', () => {
    expect(() =>
      buildConfigForEnvironment({ APP_VARIANT: 'production', EXPO_PUBLIC_DEMO_MODE: '1' }),
    ).toThrow(/not allowed/);
  });
});
