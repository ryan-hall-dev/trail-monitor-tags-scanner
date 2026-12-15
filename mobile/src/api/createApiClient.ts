// The one place that chooses the ApiClient implementation (ADR 0002).
// Demo code is loaded ONLY through the inline require below: Expo inlines EXPO_PUBLIC_DEMO_MODE at
// build time, so in production the branch folds to `if (false)` and the fake and its fixtures never
// enter the bundle (proven by scripts/check-no-demo-in-prod.sh). Never import ./fake at top level.
import type { ApiClient } from './ApiClient';
import { HttpApiClient } from './HttpApiClient';

export function createApiClient(): ApiClient {
  if (process.env.EXPO_PUBLIC_DEMO_MODE === '1') {
    type FakeApiClientModule = typeof import('./fake/FakeApiClient');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fakeApiClientModule = require('./fake/FakeApiClient') as FakeApiClientModule;
    return new fakeApiClientModule.FakeApiClient();
  }
  // Read with dot access so Expo can inline it.
  const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (apiBaseUrl === undefined || apiBaseUrl.trim() === '') {
    throw new Error(
      'EXPO_PUBLIC_API_BASE_URL is not set. Set it to the scanner API origin (see mobile/.env.example), or set EXPO_PUBLIC_DEMO_MODE=1 for the demo build.',
    );
  }
  return new HttpApiClient({ apiBaseUrl });
}

let sharedApiClient: ApiClient | null = null;

/** The one ApiClient the app uses (created on first call, then reused for the process). */
export function getSharedApiClient(): ApiClient {
  sharedApiClient ??= createApiClient();
  return sharedApiClient;
}

/** Test-only: forgets the shared client so the next call reads the environment again. */
export function resetSharedApiClientForTests(): void {
  if (process.env.JEST_WORKER_ID === undefined) {
    throw new Error('resetSharedApiClientForTests() may only run under Jest.');
  }
  sharedApiClient = null;
}
