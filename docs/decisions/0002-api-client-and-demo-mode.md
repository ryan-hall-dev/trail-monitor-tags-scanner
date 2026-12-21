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

**Update 2026-12-21 (plan `report-tag`):**
- `ApiClient` gains `reportTag` for `POST /api/v1/tags/report-damage` (body `inventory_number` + `reason`; `reported` or `already_reported` are the only successes). Statuses come from dad and were not exercised live.
- New error outcome `tag_conflict` (409). 409 maps to it for this endpoint only; lookup and roster keep mapping 409 to `unexpected_status`. Still status-only, never the body.
- Demo fixtures in `FakeApiClient` (deterministic, for Jest and Maestro): `TM-00000001` reports, then returns `already_reported`; `TM-00000404` gives 404, `TM-00000409` gives 409, `TM-00000422` gives 422, `TM-00000503` gives a server error; any other `TM-` number reports. Still behind the inline-require demo gate.
