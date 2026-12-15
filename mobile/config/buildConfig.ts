// Pure build-time helpers for app.config.ts. Kept free of Expo imports so they can be unit tested.

export type AppVariant = 'development' | 'e2e' | 'production';

const ALL_APP_VARIANTS: readonly AppVariant[] = ['development', 'e2e', 'production'];

const DEMO_MODE_ENABLED_VALUE = '1';

interface AppVariantIdentity {
  iosBundleIdentifier: string;
  androidPackageName: string;
  displayName: string;
  // Distinct per variant so deep links reach the intended build when several are installed together.
  urlScheme: string;
}

// The production bundle ID is a placeholder until TestFlight (see docs/plans/scanner-app-v1.md).
const IDENTITY_BY_APP_VARIANT: Record<AppVariant, AppVariantIdentity> = {
  production: {
    iosBundleIdentifier: 'com.trailmonitortags.scanner',
    androidPackageName: 'com.trailmonitortags.scanner',
    displayName: 'Trail Monitor Tags',
    urlScheme: 'trailmonitortags',
  },
  development: {
    iosBundleIdentifier: 'com.trailmonitortags.scanner.dev',
    androidPackageName: 'com.trailmonitortags.scanner.dev',
    displayName: 'TMT Dev',
    urlScheme: 'trailmonitortags-dev',
  },
  e2e: {
    iosBundleIdentifier: 'com.trailmonitortags.scanner.demo',
    androidPackageName: 'com.trailmonitortags.scanner.demo',
    displayName: 'TMT Demo',
    urlScheme: 'trailmonitortags-demo',
  },
};

export function parseAppVariant(rawAppVariant: string | undefined): AppVariant {
  if (rawAppVariant === undefined || rawAppVariant === '') {
    return 'development';
  }
  const matchingVariant = ALL_APP_VARIANTS.find((variant) => variant === rawAppVariant);
  if (matchingVariant === undefined) {
    throw new Error(
      `Unknown APP_VARIANT "${rawAppVariant}". Use one of: ${ALL_APP_VARIANTS.join(', ')}.`,
    );
  }
  return matchingVariant;
}

export function getAppVariantIdentity(variant: AppVariant): AppVariantIdentity {
  return IDENTITY_BY_APP_VARIANT[variant];
}

// Demo mode swaps in a fake API and fake authenticator, so it must never reach a production build,
// and the e2e build is meaningless without it.
export function assertDemoModeMatchesAppVariant(
  variant: AppVariant,
  rawDemoModeValue: string | undefined,
): void {
  const isDemoModeEnabled = rawDemoModeValue === DEMO_MODE_ENABLED_VALUE;
  if (variant === 'production' && isDemoModeEnabled) {
    throw new Error(
      'EXPO_PUBLIC_DEMO_MODE=1 is not allowed when APP_VARIANT=production. Unset EXPO_PUBLIC_DEMO_MODE for production builds.',
    );
  }
  if (variant === 'e2e' && !isDemoModeEnabled) {
    throw new Error('APP_VARIANT=e2e requires EXPO_PUBLIC_DEMO_MODE=1.');
  }
}

type IosInfoPlistEntries = Record<string, unknown>;

// Replaces the prebuild template's NSAppTransportSecurity dictionary as a whole, so every variant
// states its ATS policy explicitly. Only the development variant may reach a plain-http API host
// (e.g. a backend on the local network); local networking is kept there for Metro.
export function buildIosInfoPlist(
  variant: AppVariant,
  apiBaseUrl: string | undefined,
): IosInfoPlistEntries {
  const insecureApiHostname = getInsecureHttpHostname(apiBaseUrl);

  if (variant !== 'development') {
    if (insecureApiHostname !== undefined) {
      throw new Error(
        `EXPO_PUBLIC_API_BASE_URL must use https:// for APP_VARIANT=${variant} (got an http:// URL).`,
      );
    }
    return {
      NSAppTransportSecurity: {
        NSAllowsArbitraryLoads: false,
        NSAllowsLocalNetworking: false,
      },
    };
  }

  const developmentAppTransportSecurity: Record<string, unknown> = {
    NSAllowsArbitraryLoads: false,
    NSAllowsLocalNetworking: true,
  };
  if (insecureApiHostname !== undefined) {
    developmentAppTransportSecurity.NSExceptionDomains = {
      [insecureApiHostname]: { NSExceptionAllowsInsecureHTTPLoads: true },
    };
  }
  return { NSAppTransportSecurity: developmentAppTransportSecurity };
}

function getInsecureHttpHostname(apiBaseUrl: string | undefined): string | undefined {
  if (apiBaseUrl === undefined || apiBaseUrl.trim() === '') {
    return undefined;
  }
  let parsedApiBaseUrl: URL;
  try {
    parsedApiBaseUrl = new URL(apiBaseUrl.trim());
  } catch {
    throw new Error('EXPO_PUBLIC_API_BASE_URL is not a valid absolute URL.');
  }
  if (parsedApiBaseUrl.protocol === 'https:') {
    return undefined;
  }
  if (parsedApiBaseUrl.protocol === 'http:') {
    return parsedApiBaseUrl.hostname;
  }
  throw new Error('EXPO_PUBLIC_API_BASE_URL must start with http:// or https://.');
}
