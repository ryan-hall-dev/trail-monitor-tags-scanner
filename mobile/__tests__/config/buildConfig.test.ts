import {
  assertDemoModeMatchesAppVariant,
  buildIosInfoPlist,
  getAppVariantIdentity,
  parseAppVariant,
  parseIosBuildNumber,
  requireProductionReleaseEnv,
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

describe('parseIosBuildNumber', () => {
  it.each(['1', '12', '999999999', '100'])('accepts %p', (rawIosBuildNumber) => {
    expect(parseIosBuildNumber(rawIosBuildNumber)).toBe(rawIosBuildNumber);
  });

  it.each([undefined, '', '0', '007', '01', '1.2', '-3', '12a', ' 5', '5 ', '1e3'])(
    'rejects %p as not a positive whole number',
    (rawIosBuildNumber) => {
      expect(() => parseIosBuildNumber(rawIosBuildNumber)).toThrow(
        'IOS_BUILD_NUMBER must be a positive whole number without leading zeros',
      );
    },
  );

  it('rejects more than 9 digits', () => {
    expect(() => parseIosBuildNumber('1234567890')).toThrow(
      'IOS_BUILD_NUMBER must be at most 9 digits long.',
    );
  });
});

describe('requireProductionReleaseEnv', () => {
  const completeEnvironment = {
    APPLE_TEAM_ID: 'ABCDE12345',
    IOS_BUILD_NUMBER: '7',
    EXPO_PUBLIC_API_BASE_URL: 'https://api.example.test',
  };

  it('returns the trimmed team ID and the validated build number for production', () => {
    expect(
      requireProductionReleaseEnv('production', { ...completeEnvironment, APPLE_TEAM_ID: ' T1 ' }),
    ).toEqual({ appleTeamId: 'T1', iosBuildNumber: '7' });
  });

  it.each(['APPLE_TEAM_ID', 'IOS_BUILD_NUMBER', 'EXPO_PUBLIC_API_BASE_URL'] as const)(
    'production names %s when it is missing or blank, without echoing other values',
    (variableName) => {
      for (const emptyValue of [undefined, '', '   ']) {
        const action = () =>
          requireProductionReleaseEnv('production', {
            ...completeEnvironment,
            [variableName]: emptyValue,
          });
        expect(action).toThrow(`environment variables to be set: ${variableName}.`);
        expect(action).not.toThrow(/ABCDE12345|api\.example\.test/);
      }
    },
  );

  it('production lists every missing variable at once', () => {
    expect(() =>
      requireProductionReleaseEnv('production', {
        APPLE_TEAM_ID: undefined,
        IOS_BUILD_NUMBER: '',
        EXPO_PUBLIC_API_BASE_URL: undefined,
      }),
    ).toThrow('APPLE_TEAM_ID, IOS_BUILD_NUMBER, EXPO_PUBLIC_API_BASE_URL');
  });

  it('production rejects an invalid build number', () => {
    expect(() =>
      requireProductionReleaseEnv('production', { ...completeEnvironment, IOS_BUILD_NUMBER: '0' }),
    ).toThrow(/IOS_BUILD_NUMBER must be a positive whole number/);
  });

  it.each(['development', 'e2e'] as const)('%s needs nothing and never throws', (variant) => {
    const emptyEnvironment = {
      APPLE_TEAM_ID: undefined,
      IOS_BUILD_NUMBER: undefined,
      EXPO_PUBLIC_API_BASE_URL: undefined,
    };
    expect(requireProductionReleaseEnv(variant, emptyEnvironment)).toEqual({
      appleTeamId: undefined,
      iosBuildNumber: undefined,
    });
    expect(
      requireProductionReleaseEnv(variant, { ...emptyEnvironment, IOS_BUILD_NUMBER: 'bad' }),
    ).toEqual({ appleTeamId: undefined, iosBuildNumber: undefined });
  });
});
