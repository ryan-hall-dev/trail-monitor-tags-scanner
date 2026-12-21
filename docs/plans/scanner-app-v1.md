# Trail Monitor Tags Scanner App: V1

Status: done (Phases 0–6 complete; 6.1 live check passed 2026-12-17)
Branch: feature/scanner-app-v1

## Goal

Marshals, entrance staff and responders can scan a rider's QR tag on an iPhone and see within about 2 s whether the tag is valid. They can also reach the rider's emergency contact, online or offline. All decisions trace to [scanner-app-discovery.md](scanner-app-discovery.md) (Q1–Q53 plus dad's API contract of 2026-12-15).

## Scope

### In

- Expo (SDK 58, confirmed current stable at 1.1a) + React Native + TypeScript app in `mobile/`.
  - Built as a development build plus an `e2e` Release variant. The codebase stays Android-ready.
- Display name **Trail Monitor Tags**, the Summit Tag app icon, splash screen and logos from `Brand/`.
- Device activation (code → UUID + token in Keychain), Face ID/passcode lock, revocation handling, local deactivation.
- QR scanning (camera + torch).
  - Five result statuses with a 3 s auto-reset on Valid.
  - 10 s duplicate filter plus "previously scanned today".
  - Sound, haptic and visual feedback.
- Online lookup with a 2 s timeout, falling back to an encrypted offline roster (SHA-256 match), with roster expiry at `valid_until`.
- Emergency (ICE) screen with one contact and direct calling. It can be reopened from history after re-authentication.
- History of today's scans and daily stats (device-only, cleared at local midnight). Settings. Three tabs.
- Demo mode (fake API, fake authenticator, fixtures, simulate-scan deep link) excluded from production builds, plus a printable test-QR sheet (Q31).
- Test tooling: typecheck, lint, Jest unit/component/integration tests, Maestro e2e on the iOS Simulator.
- `DESIGN.md`, project `CLAUDE.md`, READMEs.

### Out (V1)

- Manual tag-ID entry (deferred until dad supplies a short printed code).
- Scan uploads or pending-upload UI (the backend stores no scans by design).
- Displaying membership expiry and a secondary contact. Both fields are optional and appear only if the API later sends them.
- Public or bystander emergency access (on hold).
- Android build and testing, physical-device testing, TestFlight/App Store, push notifications, background sync (foreground only; iOS gives no reliable background schedule).

## Decisions

- **Build:** Expo `expo-dev-client` for development. There is also an `e2e` variant: Release configuration, `EXPO_PUBLIC_DEMO_MODE=1`, bundle ID `com.trailmonitortags.scanner.demo`.
  - `app.config.ts` throws if a production variant has DEMO_MODE=1.
  - The production bundle ID `com.trailmonitortags.scanner` is a placeholder until TestFlight.
- **Folder:** the project folder is renamed to `/Users/ryan/Projects/apps/TrailMonitorTags` before the build. The app lives in `mobile/`.
- **Libraries (all MIT/BSD/Apache, no copyleft):**
  - Expo modules: expo-router, expo-camera, expo-secure-store, expo-local-authentication, expo-crypto, expo-sqlite (SQLCipher + `kv-store`), expo-haptics, expo-audio, expo-keep-awake, expo-network, expo-device.
  - Also: zustand and zod.
  - Dev only: jest-expo, @testing-library/react-native, better-sqlite3 (Jest SQLite shim), eslint-config-expo, prettier, and a QR generator for the test-QR sheet.
  - Maestro CLI (Apache-2.0) is installed with brew, and needs Java.
- **Storage:** see [ADR 0001](../decisions/0001-offline-roster-storage.md).
  - Token and UUID go in SecureStore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`).
  - The roster and history go in a SQLCipher DB. Its random key is stored as hex in SecureStore, validated as hex, and passed as `x'…'`.
  - The `cipher_version` check is injectable, and the app throws if it returns empty.
  - Settings live in `expo-sqlite/kv-store`, in a separate unencrypted store with no personal data. A wipe does not reset settings.
  - A first-run flag in kv-store detects a reinstall (the iOS Keychain survives uninstall). If the flag is missing, the app clears the Keychain items.
- **API layer:** see [ADR 0002](../decisions/0002-api-client-and-demo-mode.md).
  - The `ApiClient` interface has an `HttpApiClient` (real) and a `FakeApiClient`, chosen in one factory.
  - The factory selects the fake with an inline `if (process.env.EXPO_PUBLIC_DEMO_MODE === '1') { require(...) }`, never a top-level import.
  - A production-bundle grep for a sentinel string (`TMT_DEMO_FIXTURE_SENTINEL` + a fixture rider name) proves exclusion.
  - Requests send exactly the contract fields: activate sends `activation_code`, `device_name`, `platform`; lookup sends `qr_id`. (Added later by `report-tag.md`: report-damage sends exactly `inventory_number` and `reason`.) Never rider data, GPS or scan records.
- **Error mapping:** one table in `errors.ts`, verified from the backend source on 2026-12-17 (success shapes confirmed live in 6.1). Updated 2026-12-18: see the dated note at the end of this plan (403 = cluster has no active clubs, 404 = Tag not found). Only the status is read, never the body.
  - Activate: only 422 (every bad, used or expired code, one identical body) maps to `ActivationCodeRejectedError`; 429 maps to `ActivationRateLimitedError`. These **never wipe**. A 404 (wrong URL, dead tunnel) is an unexpected status ("Couldn’t reach the server").
  - Authed endpoints: 401 maps to `DeviceRevokedError` (wipe). 403 means the club is inactive: `ClubInactiveError`, no wipe, no roster fallback; the scan is Unable to verify (club inactive) and Settings shows the same message on a failed sync. A revoked tag is a 200, never an error.
  - Lookup 404 maps to `TagNotFoundError` (unknown or another club's tag). Lookup 422 or 429 are temporary or unexpected (offline fallback).
  - 429 on roster/lookup maps to `NetworkError` (rate limited).
  - Timeouts, network errors and 5xx map to `NetworkError`. Schema mismatch maps to `ContractError`.
- **Scan fallback:**
  - `NetworkError` or `ContractError` falls back to the roster.
  - `TagNotFoundError` returns Unable to verify (unknown tag) with no fallback.
  - `DeviceRevokedError` is rethrown and leads to a wipe.
  - Sync retries never retry 401/403.
- **Status mapping:**
  - A payload that isn't 64 hex characters → Invalid QR.
  - The backend's `valid`, `expired` and `revoked` map to the matching statuses.
  - An unknown or other-club tag → Unable to verify (unknown tag).
  - An unrecognised backend status (e.g. `cancelled`) → Unable to verify, which fails safe.
  - Offline: roster expired, no roster, or connection failed → Unable to verify with that reason.
  - `valid_until` is checked at every offline lookup, not only by the purge.
- **ICE button (Q6):** shown on Valid, Expired and Revoked when a contact exists. Never on Unable to verify or Invalid QR. Those results show no personal data at all (Q7).
- **History:**
  - Each row stores an encrypted snapshot: name, club, status, reason, emergency contact and source. That lets ICE reopen after the roster expires (Q20).
  - Rows are cleared at local midnight and on wipe.
  - "Previously scanned today" comes from history (Q14). The 10 s ignore window is in memory.
- **Lock (Q9):**
  - Unlock is required on cold start, on return from `background` after 5 min or more, and after 5 min idle in the foreground.
  - The background timer starts only on `background`, never on `inactive`, because Face ID and permission prompts fire `inactive`.
  - A privacy cover shows on `inactive`/`background`, except during the app's own auth prompt.
  - If no device passcode is set, a blocking "Set a device passcode" screen shows.
  - One shared `requestReauthentication()` serves lock, history → ICE, and deactivate.
- **Route gating:**
  - A pure `resolveRootRoute(session)` decides between onboarding, revoked, lock, passcode-required and tabs.
  - It is applied with expo-router `Stack.Protected`.
  - Deep links are handled in `app/+native-intent.tsx`, which is demo-gated with an inline `require`. They are queued or rejected while the app is locked or not activated.
- **Wipe/sync race:**
  - Sync is single-flight with an `AbortController` per run.
  - The wipe aborts the sync and bumps a session generation counter. Writes check that counter first.
  - The DB closes before its file is deleted.
  - An interrupted wipe (key without DB, DB without key, key without token) is finished on the next launch.
- **Revocation (Q21/Q26):** wipe the token, UUID, DB and key, then show Access Revoked. Recovery needs a new activation code.
- **Deactivation (Q22/Q25):** re-authentication, then a local wipe, with a warning that the device stays registered until a platform admin revokes it.
- **Sync (Q11):** on launch, on foreground, on network regain, every 15 min while in the foreground, and manually. Timeout 15 s, 2 retries with backoff.
- **Timeouts:** lookup 2 s, activate 10 s. Every request uses an `AbortController`.
- **Activation:** the user enters only the code. `device_name` comes from `expo-device` (fallback "iPhone"), and `platform` is `ios`.
- **Scanner elements (Q17, revised):**
  - The scanner shows 7: club, online/offline, last sync, frame, torch, manual sync, today's count.
  - Manual entry and pending uploads were removed.
  - Keep-awake stays a Settings toggle.
- **Camera:** a denied permission shows an explanation and an Open Settings button. With no camera (the Simulator), the screen renders cleanly.
- **Sound:** sound respects the silent switch, and haptics always fire. Both have toggles (Q18).
- **Logging:** a central `logger` strips tokens, QR IDs, names and phone numbers. It logs error kinds and field paths only.
- **Domain types** (task 1.1b, `mobile/src/domain/types.ts`):
  ```ts
  type ScanStatus =
    "valid" | "expired" | "revoked" | "unable_to_verify" | "invalid_qr";
  type UnableToVerifyReason =
    | "unknown_tag"
    | "roster_expired"
    | "no_roster"
    | "connection_failed"
    | "unrecognised_status";
  type VerificationSource = "online" | "offline";
  interface EmergencyContact {
    name: string;
    phone: string;
  }
  interface ScanResult {
    status: ScanStatus;
    reason?: UnableToVerifyReason;
    source?: VerificationSource;
    qrId: string;
    riderName?: string;
    clubName?: string;
    emergencyContact?: EmergencyContact;
    membershipValidUntil?: string;
    rosterSyncedAt?: string;
    previouslyScannedAt?: string;
    scannedAt: string;
  }
  interface RosterEntry {
    qrIdHash: string;
    riderName: string;
    clubName: string;
    tagStatus: string;
    emergencyContact?: EmergencyContact;
    membershipValidUntil?: string;
  }
  interface HistoryEntry extends Omit<ScanResult, "qrId"> {
    id: string;
    qrId: string;
  }
  ```
  The wire shapes (everything wrapped in `data`; roster `meta`) are verified from the backend source (2026-12-17); the the live run (6.1) confirmed the success shapes and tag hashing on 2026-12-17.
- **Route contract:** `/emergency/[historyId]` (built in 4b.2b, used by 4b.3).

## Tasks

Every task is done only when `npm run check` passes and its listed tests pass. The coordinator adds any new dependency between phases (`package.json` belongs to 1.1a/1.1b only).

### Phase 0: Workspace (coordinator)

- [x] 0.1 Prepare the workspace.
  - Rename the folder to `TrailMonitorTags` and restart the session there.
  - Run `git init`, then create branch `feature/scanner-app-v1`.
  - Add a `.gitignore` (`.DS_Store`, `.env*`, `node_modules`, `ios/`, `android/`, `*.zip`).
  - Commit docs + `Brand/` (excluding the zip and the 2 MB PDF duplicate).
  - Install Maestro + Java with brew if missing.

### Phase 1a: Scaffold

- [x] 1.1a Create the Expo SDK 58 TS app in `mobile/`.
  - Install every runtime and dev dependency.
  - `app.config.ts`:
    - Variants: development, e2e, production (the e2e variant uses the guard from Decisions).
    - Plugins: camera, SQLCipher, faceID text, plus usage strings.
    - Display name "Trail Monitor Tags", the `trailmonitortags` scheme.
    - A dev-only ATS exception driven by `EXPO_PUBLIC_API_BASE_URL`.
  - Copy `Brand/iOS/AppIcon.png`, the splash image and the logo SVGs into `mobile/assets/`.
  - TS strict, `.env.example`.
  - **Done when:** `expo run:ios` shows a placeholder screen in the iPhone 17 Pro Simulator, with a screenshot.
  - **agent:** implementer. **files:** `mobile/**`.

### Phase 1b: Tooling and docs (parallel)

- [x] 1.1b Set up tooling.
  - Lint and formatting: `eslint.config.js` (expo flat + prettier) and Prettier.
  - Jest (jest-expo) with `jest.setup.ts` mocks for secure-store, local-auth, camera and crypto (Node `createHash`).
  - A better-sqlite3 adapter for expo-sqlite.
  - Scripts: `typecheck`, `lint`, `test`, `check`, `ios`, `ios:e2e`.
  - `src/domain/types.ts`.
  - `src/logging/logger.ts`, with a PII-redaction test.
  - **agent:** implementer. **files:** `mobile/package.json`, `mobile/eslint.config.js`, `mobile/jest.config.js`, `mobile/jest.setup.ts`, `mobile/src/domain/**`, `mobile/src/logging/**`, `mobile/__tests__/logging/**`, `mobile/test-support/**`.
- [x] 1.2 Write `DESIGN.md` from the template.
  - Copy the 9 approved mockups from `~/.codex/generated_images/01a271d5-9674-7b50-8e29-3debd90f42d9/` into `docs/design/mockups/`, renamed by screen.
  - Map them to screens, noting the removed manual-entry and upload UI.
  - Take tokens from `Brand/Trail-Monitor-Tags.css`.
  - Add status colours from the mockups (green, orange, red, grey, yellow), each paired with an icon. Check WCAG AA contrast in light and dark.
  - **agent:** general. **files:** `DESIGN.md`, `docs/design/**`.
- [x] 1.3 Write the project `CLAUDE.md`.
  - What the app is, the split with dad's backend, commands, folder map.
  - Rules:
    - No PII in logs.
    - Demo mode only via the inline-require gate.
    - Activation codes come only from env and are never committed.
    - Run `npm run check` before commits.
  - **agent:** general. **files:** `CLAUDE.md`.

### Phase 2: Data layer (parallel)

- [x] 2.1 API layer in `mobile/src/api/`.
  - Files:
    - `schemas.ts` (zod) and `errors.ts` (the mapping table).
    - The `ApiClient` interface.
    - `HttpApiClient`, `createApiClient.ts`.
    - `fake/FakeApiClient.ts` + `fake/fixtures.ts`: all statuses, an other-club tag, an unrecognised status, a roster expiring soon, revoke and network-off switches. Precompute `qr_id_hash` values with a Node script.
  - `mobile/scripts/check-no-demo-in-prod.sh`: export with DEMO_MODE unset, ignore `.env`, grep for the sentinel. Run it now.
  - `mobile/scripts/generate-test-qr-sheet.ts`: fixtures → a printable PNG/PDF.
  - **Tests:**
    - Headers and exact request bodies.
    - Timeouts.
    - Every error-mapping row, including activation never wiping and the 403 re-check.
    - Fixtures validated against the schemas.
  - **agent:** implementer. **files:** `mobile/src/api/**`, `mobile/scripts/**`, `mobile/__tests__/api/**`.
- [x] 2.2 Storage in `mobile/src/storage/`.
  - **Files:**
    - `secureCredentials.ts`.
    - `database.ts`: open, hex key, injectable cipher check, close-then-delete `deleteDatabaseAndKey()`.
    - `rosterRepository.ts`: atomic replace in one transaction (serial queue + `withTransactionAsync` on the keyed connection; not an exclusive transaction, which opens an unkeyed second connection), `findByHash`, meta (`valid_until`, `synced_at`), clear.
    - `historyRepository.ts`:
      - Insert a snapshot.
      - List today's rows, `getById`, `findLatestTodayByQrId`.
      - Stats, `clearBefore`.
    - `settingsStorage.ts` + first-run flag (kv-store).
  - **Tests:**
    - Real SQL via better-sqlite3.
    - Atomic swap.
    - Midnight clear.
    - Both cipher-check branches.
    - Reinstall detection.
  - **agent:** implementer. **files:** `mobile/src/storage/**`, `mobile/__tests__/storage/**`.

### Phase 3: Services (parallel)

- [x] 3.1 Verification engine in `mobile/src/scan/`.
  - **Payload and hashing:**
    - `payload.ts`: 64-hex check, then lowercase.
    - `hash.ts`: `sha256Hex` over expo-crypto.
  - **Duplicate filter:** `duplicateFilter.ts`, a 10 s in-memory window.
  - **`verifyScan.ts`:**
    - Applies the fallback and status rules from Decisions.
    - Sets `previouslyScannedAt` from history.
    - Writes a snapshot of every result.
  - **Tests:**
    - Hash vector, including the "don't hex-decode" check.
    - Every status and reason.
    - Each fallback branch.
    - Expiry at scan time.
    - No PII for unknown or other-club tags.
    - The duplicate window.
    - An integration test with real repositories + `FakeApiClient`.
  - **agent:** implementer. **files:** `mobile/src/scan/**`, `mobile/__tests__/scan/**`.
- [x] 3.2a Session in `mobile/src/session/`.
  - `deviceSession.ts`: activate, credentials, `wipeDevice()` (abort sync, bump generation, close/delete DB, delete key and credentials), and interrupted-wipe recovery.
  - `sessionStore.ts`: the store shape for all of 3.2.
  - `reauth.ts`: `requestReauthentication()`, the passcode-present check, and a `DeviceAuthenticator` interface. The fake authenticator is demo-gated.
  - `resolveRootRoute.ts`.
  - **Tests:** wipe completeness, interrupted-wipe recovery, the route resolver table, and the no-passcode case.
  - **agent:** implementer. **files:** `deviceSession.ts`, `sessionStore.ts`, `reauth.ts`, `resolveRootRoute.ts`, `mobile/src/session/fake/**`, `mobile/__tests__/session/session/**`.
- [x] 3.2b Lock in `mobile/src/session/lockController.ts`.
  - The lock rules from Decisions, using AppState and an idle timer.
  - Ignores `inactive` and the app's own prompts.
  - The privacy cover flag.
  - **Tests:** fake timers and every transition.
  - **agent:** implementer. **files:** `lockController.ts`, `mobile/__tests__/session/lock/**`.
- [x] 3.2c Sync and midnight reset.
  - `rosterSync.ts`:
    - Triggers per Decisions; single-flight with abort and the generation check.
    - Bounded retries, never on 401/403.
    - Expiry purge and wipe on revoke.
  - `midnightReset.ts`.
  - **Tests:**
    - Concurrent triggers produce one download.
    - Wipe during sync leaves no data.
    - Retry rules.
    - Purge.
  - **agent:** implementer. **files:** `rosterSync.ts`, `midnightReset.ts`, `mobile/__tests__/session/sync/**`.
- [x] 3.3 Feedback and settings.
  - Feedback in `mobile/src/feedback/`: success and warning sound + haptic patterns, using two CC0 or self-generated sounds in `mobile/assets/sounds/` (licence noted).
  - Settings in `mobile/src/settings/settingsStore.ts` over `settingsStorage`.
  - **Tests:** the toggles are respected.
  - **agent:** implementer. **files:** `mobile/src/feedback/**`, `mobile/src/settings/**`, `mobile/assets/sounds/**`, `mobile/__tests__/feedback/**`.

### Phase 4a: Theme and shell (in order)

- [x] 4a.1 Theme + components.
  - Theme in `mobile/src/theme/`: light/dark tokens from DESIGN.md, following the system or the Settings override.
  - Components in `mobile/src/components/`, each with a test: Button, Card, ScreenHeader, StatusBadge (colour + icon + label), ConnectivityPill, InfoRow, PrivacyCover.
  - **files:** `mobile/src/theme/**`, `mobile/src/components/**`, `mobile/__tests__/components/**`.
- [x] 4a.2 Root gate + tabs.
  - `app/_layout.tsx`: `Stack.Protected` via `resolveRootRoute`, the privacy cover, the midnight reset and the sync lifecycle.
  - `app/(tabs)/_layout.tsx`, plus placeholders `index.tsx`, `history.tsx` and `settings.tsx`.
  - **Tests:** the gate renders the right stack.
  - **files:** `mobile/app/_layout.tsx`, `mobile/app/(tabs)/**`, `mobile/__tests__/app/**`.

### Phase 4b: Screens (parallel; DESIGN.md tokens + 4a components; tests in `mobile/__tests__/features/<name>/**`)

- [x] 4b.1 Onboarding.
  - `activate.tsx`: paste, uppercase, rejected/expired errors that never wipe.
  - `activated.tsx`: club confirmation and the first authentication.
  - `roster-ready.tsx`: first sync and camera permission.
  - **files:** `mobile/app/(onboarding)/**`, `mobile/src/features/onboarding/**`.
- [x] 4b.2a Scanner.
  - `app/(tabs)/index.tsx` + `src/features/scanner/**`.
  - The 7 elements, torch, the denied and no-camera states, and keep-awake when enabled.
  - `app/+native-intent.tsx`: the demo-gated `debug/scan` deep link, respecting the gate.
  - **files:** the paths above.
- [x] 4b.2b Results + ICE.
  - `src/features/scan-result/**`:
    - Five panels.
    - The Valid 3 s countdown, which pauses while ICE is open.
    - The Offline badge with sync time, and the Unable-to-verify reason + next action.
    - The ICE button rule.
    - Feedback calls.
  - `app/emergency/[historyId].tsx`: one contact with `tel:` calling, and no auto-dismiss.
  - **files:** the paths above.
- [x] 4b.3 History.
  - `app/(tabs)/history.tsx` + `src/features/history/**`.
  - Stats header, today's list (newest first), and tap → `requestReauthentication()` → `/emergency/[historyId]`.
  - **files:** the paths above.
- [x] 4b.4 Settings + lock + revoked + passcode-required.
  - `app/(tabs)/settings.tsx` + `src/features/settings/**`.
  - Settings groups:
    - Registration.
    - Sync status and manual sync.
    - Preferences.
    - About.
    - Deactivate, with re-auth and a warning.
  - Screens: `app/lock.tsx`, `app/revoked.tsx`, `app/passcode-required.tsx`.
  - **files:** the paths above.
- All 4b tasks: **agent:** implementer.

### Phase 5: Verification and docs (parallel)

- [x] 5.1a Maestro onboarding and security flows in `mobile/.maestro/onboarding-security/`, run against the e2e build with `clearState` + `clearKeychain`.
  - Flows:
    - Activate, including a rejected code.
    - Lock and unlock (fake authenticator).
    - Revoke → wipe → revoked screen.
    - Deactivate.
    - A deep link while locked is blocked.
  - **agent:** implementer.
- [x] 5.1b Maestro scanning flows in `mobile/.maestro/scanning/`.
  - Each status via the deep link.
  - Valid auto-reset.
  - Duplicate scan.
  - Offline fallback, including "offline Valid" proving the real expo-crypto hash matches.
  - Expired roster.
  - History → ICE.
  - Settings toggles.
  - Screenshots of every screen in light and dark (scratchpad).
  - **agent:** implementer.
- [x] 5.2 `README.md` + `mobile/README.md`: setup, variants, env vars, demo mode, tests, test-QR sheet, connecting to dad's backend. **agent:** general.

### Phase 6: Real backend milestone

- [x] 6.1 Live contract check (passed 2026-12-17). Needed from dad:
  - A dev URL reachable from Ryan's Mac (Herd Expose or ngrok HTTPS).
  - A fresh activation code, from env only.
  - The QR text of one test tag.

  Then:
  - Run `npm run test:live`, an env-gated Jest suite that never runs in the default `test`: activate → lookup → roster → hash match.
  - Reuse the same credentials in the Simulator via the deep link, so only one code is spent.
  - Confirm the schemas and error table against the live platform (they were verified from source on 2026-12-17), and remove the last `// ASSUMED`.
  - **Result:** activate (201), roster (200, 1 entry) and lookup (200, `valid`, emergency contact present) all matched the zod schemas with no code change. `meta.valid_until` parses as a date; the test tag's sha256 hash was found in the roster (hashing confirmed). Error statuses were not exercised live (they stay verified from source only).

  **agent:** implementer + coordinator. **files:** `mobile/__tests__/live/**`, `mobile/src/api/schemas.ts`, `mobile/src/api/errors.ts`.

## Test plan

- **Tooling (agreed with Ryan on 2026-12-15):**
  - `tsc --noEmit`, `expo lint`, Jest (jest-expo + RNTL + better-sqlite3).
  - Maestro on the iOS 26.5 Simulator (iPhone 17 Pro) against the e2e Release variant.
- **Critical flows:**
  - Activation:
    - Unit tests plus Maestro.
    - A rejected code never wipes.
  - Permissions:
    - Club isolation: the other-club fixture shows no personal data.
    - Revocation wipe, including the 403 re-check.
    - Lock and re-auth.
    - A blocked deep link while locked.
    - No-passcode handling.
  - Data writes:
    - Atomic roster swap.
    - History snapshot + midnight clear.
    - Complete wipe.
    - Wipe during sync.
    - Interrupted-wipe recovery.
  - Offline:
    - Fallback branches.
    - Expiry at scan time.
    - The real-runtime hash check in Maestro.
- **Privacy:**
  - A logger redaction test.
  - Exact request-body tests.
  - The production-bundle sentinel grep (from 2.1 onward).
  - A check that production config has no ATS exception or arbitrary loads.
- **Process:**
  - `/quality-check` after each phase.
  - After 4b and 5, run the app in the Simulator and compare screenshots with the DESIGN.md mockups.
- **Not verifiable here:**
  - Real camera scanning, real Face ID and Keychain enforcement need a physical iPhone and Apple developer signing (a later milestone).
  - The live backend contract was checked in 6.1 (2026-12-17).

## Log

- 2026-12-15: Plan approved by Ryan. Folder renamed from `Trailmonitor ` (trailing space) to `TrailMonitorTags`. Previous chat history (Claude Code + Codex discovery) is not carried into new sessions; these docs are the source of truth.
  - Already done: the brand pack was sent to dad, and he restyled his site with it. Ryan has a draft reply to dad covering the short code for manual entry, membership expiry in the API, a second contact + relationship, error examples, a reachable test URL, and a fresh activation code. Not yet confirmed as sent. Also add: how `cancelled` maps to API statuses, and whether lookup/roster can include tag valid-until.
  - Dad shared one live activation code in chat. It was deliberately not stored or used. Ask for a fresh one for 6.1.
  - Next action: Phase 0.1 via `/build-feature scanner-app-v1`.
- 2026-12-15: Phases 0–1 done (build-feature).
  - 0.1: git init on `feature/scanner-app-v1`. The root `.gitignore` scopes `ios/`/`android/` to `/mobile/`: macOS git is case-insensitive, so plain `ios/` had ignored `Brand/iOS`. Java 21 comes from brew. Brew refused Maestro because the Command Line Tools are older than Xcode 27, so Maestro 2.14.0 was installed from the official GitHub release zip into `~/.maestro`. Run it with `JAVA_HOME=$(brew --prefix openjdk@21)/libexec/openjdk.jdk/Contents/Home` and `MAESTRO_CLI_NO_ANALYTICS=1`.
  - 1.1a: Expo 58.1.3, RN 0.88.2, React 19.3, TS 6.0. The dev build ran on the iPhone 17 Pro Simulator (placeholder screenshot checked). The production and e2e Info.plist has no ATS exceptions. The prod + DEMO guard throws. expo-dev-client native code links into Release builds but stays inactive; its `exp+` scheme is dev-only. npm audit: 0 high/critical, 22 moderate in build tooling (the only fix is a forced downgrade, so they are left).
  - 1.1b: `npm run check` green (57 tests). Coordinator decision: a URL scheme per variant (`trailmonitortags`, `-dev`, `-demo`) to avoid deep-link collisions in the Simulator. Notes for later tasks: RNTL 14 render/act are async; never replace `process.env` with a new object in tests; the SQLite adapter and kv-store mocks live in `mobile/test-support/`.
  - 1.2/1.3: DESIGN.md (all colour pairs pass AA; light status shades darkened slightly vs the mockups; dark status colours are agent picks) and the project CLAUDE.md.
  - Deviation: commits are made per phase as checkpoints instead of one final commit, because of the build's size.
- 2026-12-15: Phase 2 done. `npm run check`: 273 tests. The sentinel script passes (production export clean, demo probe positive).
  - Reviewer: no blockers. All should-fix items are fixed:
    - The lookup-403 re-check has its own 3 s, status-only budget, so a worst-case scan takes about 5 s and never downloads the roster.
    - Requests use `redirect: 'error'`.
    - The DB never opens lazily. Callers must call `openEncryptedDatabase()`. After a wipe, operations throw `DatabaseWipedError`, and anything queued behind the wipe fails.
    - A corrupt DB key is replaced, along with its DB.
    - The roster insert uses a prepared statement.
    - A CHECK constraint keeps personal data out of unable_to_verify/invalid_qr history rows.
    - Jest runs with TZ pinned to Europe/London, plus DST tests.
  - Phase 3 must:
    - Run the reinstall check, then open the DB at startup if credentials exist, and open it after activation.
    - Never nest DB calls.
    - When `loadDeviceCredentials()` is null but `hasDatabaseKey()` is true, run `deleteDatabaseAndKey()`.
    - Take the activated club name from the roster, because the activate response has none.
- 2026-12-16: Phase 3 done. `npm run check`: 562 tests. The sentinel script passes, including the demo authenticator marker.
  - Reviewer: no blockers. All should-fix items are fixed:
    - Activation always starts on a fresh DB and key.
    - A wipe always attempts DB deletion even if the credential delete fails.
    - Activation bumps the session generation, and a stale sync can't wipe or write into a new session.
    - A DB open failure during activation rolls back the credentials.
    - A passcode-check failure fails closed.
    - A half-failed revoke wipe is finished at the next launch and reports `revoked`.
    - Only NetworkError is retried.
    - `appLock.ts` is one lock source of truth: `startAppLock`, `unlockApp`, `recordAppActivity` and `onReturnedFromBackground`. Never unlock via `setLocked(false)` directly.
    - The duplicate filter is keyed on the trimmed raw payload.
  - Phase 4 wiring rules:
    - Call `initializeDeviceSession()`, then start roster sync (`getSharedApiClient()`) and the midnight reset.
    - Pass `onReturnedFromBackground` to `startAppLock`: run `refreshDevicePasscodeStatus`, `notifyAppForegrounded`, and `midnightReset.runNow`.
    - Call `recordAppActivity()` on every accepted scan and on touches.
    - The scan screen drops `StaleScanSessionError`, wipes on `DeviceRevokedError`, ignores `RequestCancelledError`, and keeps one duplicate filter per screen lifetime.
    - The onboarding roster-ready screen calls `syncNow('manual')`, and the last onboarding screen calls `completeOnboarding()`.
    - The revoked screen's "Activate again" calls `acknowledgeRevokedNotice()`.
    - Haptics have a Settings toggle (Q18); DESIGN.md is aligned.
  - Not verifiable here: real sound and haptics, and the silent switch (needs a physical iPhone).
- 2026-12-16: Phase 4a done. `npm run check`: 688 tests. The dev build boots in the iPhone 17 Pro Simulator to "Activate this device" with no red screen (screenshot checked).
  - Added `@expo/vector-icons` (MIT, Expo-bundled); `Icon.tsx` now uses Ionicons. `react-native-svg` was skipped: the PNG symbol is used instead.
  - Hooks for 4b: `useRosterSync()`, `useMidnightResetSubscription(cb)` (from `src/app-shell/AppShellProvider.tsx`).
  - Route safety: every route file under `app/` must be listed in `src/app-shell/rootRouteScreens.ts` (a test enforces it). 4b.2b adds `'emergency/[historyId]'` to the `tabs` list; 4b.1 changes the onboarding entry if it adds an `(onboarding)/_layout.tsx`.
  - Onboarding calls `activateDevice(code, getSharedApiClient())` itself.
  - Environment note: `xcodebuild -runFirstLaunch` processes are stuck (CoreSimulator 1174.21 vs Xcode's 1215.3); `simctl` works at the moment. The installed dev build predates the per-variant URL schemes, so rebuild the dev client before deep-link tests.
- 2026-12-16: Phase 4b done. `npm run check`: 997 tests. The sentinel script passes in both directions on the full app.
  - Screens built: onboarding (activate → activated → roster-ready), the scanner (7 elements), the five result panels, the emergency contact screen, history, settings, lock, revoked, and passcode-required.
  - Reviewer: no blockers. All should-fix items are fixed:
    - **Emergency call:** `tel:` is opened directly (no `canOpenURL`). Numbers with extensions are cut at the extension marker, and an unusable number shows "Dial manually" with no Call button.
    - **Double tap:** one Emergency tap pushes one screen, with a safety reset.
    - **VoiceOver:** it is trapped to the result overlay.
    - **Emergency route:** the gating test now covers it.
    - **Deep links:** release builds reject non-root links (dev builds pass through).
    - **Privacy rule:** one shared status helper, `scanStatusAllowsPersonalData`.
    - **Emergency screen:** it clears when midnight resets history.
  - Not verified here: the screens in the Simulator (Phase 5 Maestro + screenshots), real VoiceOver, the real dialer, camera, torch and Face ID.
  - Open design nits for Phase 5 to judge: the result overlay has no club header (DESIGN.md §8); the countdown bar steps in 1 s increments rather than a 150 ms fade plus a linear bar (§10).
- 2026-12-16: Phase 5 prep done (e2e harness). `npm run check`: 1080 tests; the sentinel script passes (new `TMT_DEMO_CONTROLS_SENTINEL` marker, both directions).
  - New demo-only deep links (`trailmonitortags-demo://debug/scenario|authenticator|lock`; strict parser; they can never unlock; absent from production).
  - New scripts: `npm run e2e:build` and `npm run e2e:test -- <udid> <flow>`. The e2e app builds in about 3.5 min (JS-only rebuild 15–30 s).
  - Maestro 2.14.0 drives the iOS 26.5 Simulator headless (Xcode 27.3 has no Simulator.app). The iOS "Open in app?" alert for custom-scheme links is primed by a separate Maestro run first. Smoke flows pass on the iPhone 17 Pro and Pro Max concurrently.
  - Visual finding from the first real screenshot: the status bar text is black on the dark Forest header (poor contrast); to fix.
- 2026-12-17: UI/accessibility fix round (History, Settings, Emergency, DESIGN.md).
  - History: the stats card shows **unique riders** next to the total (distinct tags among Valid/Expired/Revoked today; Unable to verify and Invalid QR never count, discovery Q23), also in its VoiceOver label. Rows without a chevron reserve its width so the time column aligns.
  - VoiceOver: `InlineMessage` and the History re-auth banner announce themselves when they appear or change. The banner now reads "Couldn’t confirm it’s you. Tap the scan again to view the emergency contact."
  - Settings: Appearance is three inline radio rows (System / Light / Dark) instead of a 4-button alert, which Android cannot show (max 3 buttons). Maestro `settings-toggles.yaml` uses the new row ids.
  - Emergency: the phone number uses `section` size, "This scan is no longer available." has its full stop, and the "can’t place the call" notice is announced.
  - DESIGN.md records: no Valid auto-reset with a screen reader on ("Tap Scan next to continue."), the result appears instantly (no animation in V1), Increase Contrast is not handled in V1, the Emergency "Back" button and title-size rider name, the "No offline roster" / "Sync failed" pill states, inline Appearance rows, unique riders, and one term "platform admin".
  - API and scan logic (same round):
    - **Roster rows are validated per row:** one malformed rider record is dropped instead of failing the whole roster; only the drop count is logged (no PII).
    - **`valid_until` format** is still to confirm in task 6.1: ISO 8601 with an offset or `Z` is assumed; a zoneless Laravel `YYYY-MM-DD HH:mm:ss` is rejected rather than guessed.
    - **Rejected activation code:** only a JSON 404 counts as "code not recognised". A non-JSON 404 (dead tunnel page, missing route; seen in the first live run) reads as "Couldn’t reach the server".
    - **Offline unknown tag:** "Not on the offline roster" with **Sync now** (the rider may have been added since the last sync); the online copy stays "Tag not recognised". An offline Unable to verify shows the Offline badge with the roster sync time only.
    - **Duplicate filter:** Valid, Expired, Revoked and Invalid QR all hold the 10 s window, including after Scan next (the tag is usually still in the frame). Only Unable to verify and a failed verification free the tag at once, so a retry or Sync now works immediately.
    - **Task 6.1:** the credential-reuse deep link check is dropped; it would need a second activation code.
  - Header and Settings: no Online/Offline indicator (Settings "Connection, Checking…") until the first network state arrives; the sync pill shows a day prefix when the last sync was not today. Copy uses curly apostrophes throughout; the already-activated Activate screen is titled "Finish setup".
- 2026-12-17: API layer aligned to the backend's real contract, verified from dad's source (read-only; no network, live run 6.1 still to confirm).
  - **Wire shapes:** every success body is wrapped in `data`. Activate also returns `club_name` (shown on "Device activated" before the first sync). Roster is `{data: [...], meta: {club_name, generated_at, valid_until, count}}`; the roster expiry is `meta.valid_until` (ISO 8601 with an offset), per-row `valid_from`/`valid_until` are the tag's window and ignored. Lookup has no membership expiry. `tag_status` is valid, revoked or expired only.
  - **Activation:** the backend gives one identical 422 for every bad, used, revoked or expired code, so the "expired" detection and `ActivationCodeExpiredError` are removed; one message: "That code isn’t valid, has expired or was already used. Ask your platform admin for a new one." A 429 (5 per minute per IP) is a new outcome: "Too many tries. Wait a minute and try again."
  - **Club inactive (403):** new `ClubInactiveError`. No wipe, no roster fallback, and the old "lookup 403, re-check the roster" logic is deleted. A scan is Unable to verify with the new reason `club_inactive` ("Club not active": "This club isn’t active. Ask your platform admin."; DB migration 2 rebuilds `scan_history` to allow it); a failed sync shows the same sentence in Settings. 401 stays the only wipe.
  - **Other:** 429 on lookup/roster is a temporary failure (offline fallback). Lookup 422 (malformed `qr_id`, which the app already prevents) is an unexpected status, same fallback. Failure bodies are no longer read or parsed. Fake API, fixtures, live test, Maestro flows (`activate-rejected.yaml` replaces `activate-rejected-and-expired.yaml`) and READMEs follow the same shapes; new `__tests__/api/backendContract.test.ts` pins literal samples and every status mapping.
  - **Open questions for dad:** (1) Is the 403 "This club is not active." only about the club being switched off, and should a device of an inactive club stay usable offline? (we currently refuse to use the stored roster on a lookup 403 and show Unable to verify). (2) A lost activate response (timeout after the server spent the single-use code) burns the code with no way to retry; can a retry with the same code and device be made idempotent, or is a new code the only route? (the app hints "ask for a new code" after a timeout).
- 2026-12-17: Task 6.1 done. `npm run test:live` against dad's Expose share: activate 201, roster 200 and lookup 200 all MATCH the schemas, so `mobile/src/api` needed no change. Confirmed: `meta.valid_until` parses as a date, `club_name` is present in activate and roster meta, the tag hash is sha256 of the lowercase 64-hex QR text, and the emergency contact is present. Earlier runs against a dead Expose URL returned an Expose HTML 404, which the app already reads as "Couldn’t reach the server". Not confirmed live: error statuses (401/403/422/429) and live DB/RLS behaviour; the two open questions for dad (inactive club offline, idempotent activate retry) remain.
- 2026-12-18: API aligned with dad's club cluster update (plan `api-scan-results-alignment`; dad commits `df2f61c`, `d640414`; shapes verified from source, not yet confirmed live, task 5.2). The text above is history; where it differs, this note wins:
  - Wire: activation and roster `meta` carry `club_cluster {id,name}` and `clubs` instead of `club_name` (the app shows the cluster name). Lookup and roster rows gain `result` and `reason`.
  - Reason union: a new `TagReason` (`expired`, `not_yet_valid`, `rider_inactive`, `rider_cancelled`, `tag_revoked`, `tag_damaged`) rides on `ScanResult.tagReason` and the roster row. `tag_status` still picks the screen (valid, expired, revoked); `reason` only sets the detail line, and an unknown reason shows the generic "Tag expired" / "Tag revoked". An unknown `tag_status` still fails safe to Unable to verify. `UnableToVerifyReason` is unchanged.
  - Status mapping: an online unknown tag (404 `tag_not_found`) is no longer Unable to verify; it is Invalid QR titled "Tag not found" (`ScanResult.invalidQrCause`). Offline unknown stays Unable to verify ("Not on the offline roster").
  - 403 now means the scanner's cluster has no active clubs: "No active clubs". Still no wipe and no roster fallback. 401 is still the only wipe. Only the status is read, never the body.
