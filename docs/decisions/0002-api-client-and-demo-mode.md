# 0002: API client interface and dev-only demo mode
Date: 2026-12-15 · Status: proposed

**Context:**
- Dad's backend is new, untested, and unreachable from Ryan's Mac for now.
- The Simulator has no camera.
- We must build and test the whole app before the real API is available.

**Decision:**
- An `ApiClient` interface with `HttpApiClient` (real, zod-validated responses) and `FakeApiClient` (fixtures for every status, offline, expiry and revocation), selected in one factory.
- The fake and the simulate-scan deep link load only when `EXPO_PUBLIC_DEMO_MODE=1` in a dev build.
- A production-bundle grep proves they're excluded.

**Rejected:**
- MSW: an extra dependency and polyfill friction in React Native for no added value at this stage.

**Consequences:**
- Success shapes were confirmed by the live contract check (plan task 6.1, 2026-12-17); error statuses come from the backend source and were not exercised live.
