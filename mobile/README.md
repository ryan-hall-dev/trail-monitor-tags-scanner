# Trail Monitor Tags: mobile app

Expo SDK 58 + React Native + TypeScript. Project overview: [`../README.md`](../README.md). All commands below run from this `mobile/` folder.

## Prerequisites

- Node >= 22.18, and Xcode (with an iOS Simulator runtime) and CocoaPods.
- For end-to-end tests only: Java 21 (`brew install openjdk@21`) and Maestro 2.14.
  - Maestro was installed from the official GitHub release zip into `~/.maestro`, because `brew` refused it with the old Command Line Tools.
  - The e2e scripts set `JAVA_HOME` and `MAESTRO_CLI_NO_ANALYTICS=1` themselves. For manual `maestro` commands set them yourself:
    `export JAVA_HOME=$(brew --prefix openjdk@21)/libexec/openjdk.jdk/Contents/Home MAESTRO_CLI_NO_ANALYTICS=1`
- Expo Go does not work. The app needs a development build (SQLCipher is native code).

## Install

```sh
npm ci
```

## The three app variants

Chosen with the `APP_VARIANT` environment variable (`app.config.ts`, `config/buildConfig.ts`). The npm scripts set it for you.

| Variant                 | Bundle ID                           | URL scheme              | Display name       | Plain `http://` API                                    | Demo mode |
| ----------------------- | ----------------------------------- | ----------------------- | ------------------ | ------------------------------------------------------ | --------- |
| `development` (default) | `com.trailmonitortags.scanner.dev`  | `trailmonitortags-dev`  | TMT Dev            | Allowed for the one host in `EXPO_PUBLIC_API_BASE_URL` | Optional  |
| `e2e`                   | `com.trailmonitortags.scanner.demo` | `trailmonitortags-demo` | TMT Demo           | No                                                     | Required  |
| `production`            | `com.trailmonitortags.scanner`      | `trailmonitortags`      | Trail Monitor Tags | No                                                     | Refused   |

- **ATS (iOS network security):** `development` allows local networking (for Metro) and, if the API URL is `http://`, an exception for that one host. `e2e` and `production` allow no exceptions and fail the build if the API URL is not `https://`.
- **Guard:** the config throws if `APP_VARIANT=production` and `EXPO_PUBLIC_DEMO_MODE=1`, and if `APP_VARIANT=e2e` without demo mode. Each variant has its own scheme and bundle ID so they can be installed side by side.

## Environment variables

Copy `.env.example` to `.env.local`. Values starting `EXPO_PUBLIC_` are baked into the app, so never put secrets there.

| Variable                   | Meaning                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_BASE_URL` | The server **origin**, e.g. `https://example.test`. The app adds `/api/v1/...` itself. |
| `EXPO_PUBLIC_DEMO_MODE`    | `1` = use the fake API and fake authenticator (development and e2e only).              |

**Activation codes never go in files** (not `.env`, code, fixtures, docs or Maestro flows). Type or paste them into the app.

## Run the app

```sh
npm run ios        # development variant: prebuild + build + launch in the Simulator
npm run ios:e2e    # e2e (demo, Release) variant: prebuild + build + launch
npm run release:ios:archive  # production archive for TestFlight (needs APPLE_TEAM_ID, IOS_BUILD_NUMBER, EXPO_PUBLIC_API_BASE_URL in the shell env; never uploads; see docs/release/testflight-checklist.md)
```

`npm run ios` deletes and regenerates `ios/` (it is generated and git-ignored). `npm start` runs Metro on its own.
To use the fake backend in the development variant: `EXPO_PUBLIC_DEMO_MODE=1 npm run ios`.

## Demo mode

Demo mode replaces the backend and Face ID so the whole app can be tried and tested with no server or phone.

- **Fake API** (`src/api/fake/FakeApiClient.ts`) serving **fixtures** (`src/api/fake/fixtures.ts`): a valid rider with and without an emergency contact, expired, revoked, one tag per backend reason (expired, not yet valid, rider inactive, rider cancelled, tag revoked, tag damaged), an unrecognised status, another club's tag, an unregistered tag ("Tag not found"), and a non-tag payload.
- **Fake authenticator** instead of Face ID, so unlock can succeed, fail or cancel on command.
- **Demo activation codes** (fakes, safe to document): `DEMO-ACTIVATE` succeeds. Any other code is rejected (like the real backend, which answers every bad, used or expired code with the same 422).
- It is enabled only through an inline `require` behind `process.env.EXPO_PUBLIC_DEMO_MODE === '1'`, never a top-level import (see [ADR 0002](../docs/decisions/0002-api-client-and-demo-mode.md)).

### Demo deep links

Only the demo build handles these (scheme `trailmonitortags-demo`; the `-dev` scheme works too when development runs in demo mode). Every other build redirects `debug/...` links to `/` and does nothing. Unknown parameters, unknown values or a link that changes nothing are rejected. No link can unlock the app.

Try one in the Simulator: `xcrun simctl openurl booted "trailmonitortags-demo://debug/scan?payload=valid"`

| Link                                                                                                   | Effect                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `debug/scan?payload=<key or 64 hex>`                                                                   | Scan a payload. Keys: `valid`, `valid_no_contact`, `expired`, `revoked`, `not_yet_valid`, `rider_inactive`, `rider_cancelled`, `cancelled`, `tag_damaged`, `other_club`, `unknown`, `invalid`. Only works on the unlocked tabs. |
| `debug/scenario?revoked=1\|0&offline=1\|0&rosterValidForSeconds=0..2592000&latencyMs=0..60000&reset=1` | Change the fake backend (any subset of keys; `reset=1` restores defaults first). `revoked=1` applies on the next sync or lookup. `rosterValidForSeconds` applies to the next roster download.                                   |
| `debug/authenticator?passcodeSet=1\|0&next=success\|failure\|cancel`                                   | Set the result of every later unlock prompt, and whether a device passcode exists.                                                                                                                                              |
| `debug/lock`                                                                                           | Lock the app now. The fake authenticator succeeds by default, so send `debug/authenticator?next=failure` first to see the lock screen stay.                                                                                     |

Full detail and every on-screen selector: [`.maestro/_shared/README.md`](.maestro/_shared/README.md).

## Printable test-QR sheet

```sh
npm run generate:test-qr                      # writes tmt-test-qr-sheet.pdf to the system temp folder
npm run generate:test-qr -- ~/Desktop/qr.pdf  # or choose the output file
```

One A4 PDF with a QR per demo fixture, each labelled with the result the demo build should show. For use on a physical iPhone in demo mode. It is demo data only. `npm run fixtures:hashes` re-checks the fixtures' offline hashes after you change one.

## Tests

```sh
npm run check        # typecheck + lint + all Jest tests: run before every commit
npm run typecheck    # tsc --noEmit
npm run lint         # eslint
npm test             # Jest only (excludes the live API check)
npm run test:live    # live API contract check; needs env vars, see "Connecting to dad's backend"
npm run format       # Prettier (format:check to only check)
```

- **Jest** with `jest-expo` and React Native Testing Library. SQLite code runs against real SQL through a `better-sqlite3` adapter (`test-support/`). Tests live in `__tests__/`, with screens under `__tests__/features/<name>/`. Time zone is pinned to Europe/London.
- **Maestro** end-to-end flows run on the iOS Simulator against the e2e variant. Flow folders in `.maestro/`:
  - `smoke/`: boot, activate, scenario deep link (exist and pass).
  - `onboarding-security/` (7 flows) and `scanning/` (8 flows): exist and pass.
  - `_shared/`: reusable subflows.

```sh
npm run e2e:build                                  # build the e2e app (~3.5 min first time, ~15 s for JS-only changes)
xcrun simctl list devices                          # find a Simulator UDID
npm run e2e:test -- <simulator-udid> .maestro/smoke
npm run e2e:test -- <simulator-udid> .maestro/onboarding-security   # or .maestro/scanning
```

Builds and flows, env vars and debugging: [`scripts/e2e/README.md`](scripts/e2e/README.md). Run one build at a time.

### Production-bundle check

```sh
npm run check:no-demo
```

Builds production and demo bundles and searches them for demo markers. Passes only if the production bundle has none and the demo bundle has all of them.

## Connecting to dad's backend (plan task 6.1)

Passed on 2026-12-17. Needs from dad:

1. A dev URL reachable from this Mac over HTTPS (Herd Expose or ngrok).
2. A fresh activation code (one use; never save it in a file).
3. Optional: the QR text of one test tag (64 hex).

Then:

1. Run the live contract check once (it **spends the activation code**, so the app needs another one):

   ```sh
   TMT_LIVE_API_BASE_URL=https://… TMT_LIVE_ACTIVATION_CODE=… npm run test:live -- apiContract
   ```

   - Set the variables in the shell for this one run, never in a file. If `TMT_LIVE_API_BASE_URL` or `TMT_LIVE_ACTIVATION_CODE` is missing the run stops before any request.
   - `TMT_LIVE_TEST_QR_TEXT` (the test tag's 64-hex QR text) is optional. When unset, the tag lookup and the roster test-tag hash check are skipped (the report shows `[lookup] SKIPPED`), which leaves the lookup contract unverified. Set it for the release gate.
   - Run `-- apiContract` and `-- reportTag` as separate runs. Each spends its own one-time activation code. `reportTag` also needs `TMT_LIVE_REPORT_INVENTORY_NUMBER`: use a throwaway tag, because the report really revokes it.
   - It uses the real `HttpApiClient`: one activate call (never retried; the token stays in memory), then roster download, the test-tag hash match and tag lookup (the last two only when the QR text is set).
   - The report shows, per endpoint, the HTTP status, the response's field names and JSON types, and any schema issue paths. It never prints names, phones, tokens, QR text or hashes.
   - `npm test` and `npm run check` never run it (`__tests__/live/` is excluded; `jest.live.config.js` runs it).

2. Put the URL (origin only) in `.env.local` as `EXPO_PUBLIC_API_BASE_URL`, with `EXPO_PUBLIC_DEMO_MODE` empty.
3. Run `npm run ios`, type a fresh code in the app, and scan or deep-link the test tag.
4. Compare the report with `src/api/schemas.ts` and `src/api/errors.ts`, and fix any mismatch.

## Storage and security

Details: [ADR 0001](../docs/decisions/0001-offline-roster-storage.md).

- **Keychain (expo-secure-store, this device only, when unlocked):** the auth token, the scanner UUID and a random database key.
- **Encrypted database (SQLCipher):** the offline roster and today's scan history. The app refuses to run if encryption is not active.
- **Settings:** a separate unencrypted store holding no personal data (sounds, haptics, appearance). A first-run flag in it detects a reinstall and clears leftover Keychain items.
- **Wipe:** on revocation or deactivation, the token, UUID, database and key are deleted (settings are kept). An interrupted wipe finishes on the next launch. A rejected activation code never wipes anything.
- **Lock:** Face ID or device passcode on cold start and after 5 minutes in the background or idle. A privacy cover hides the screen when the app is inactive.
- **Logs:** go through one logger that strips tokens, QR IDs, names and phone numbers.
- **Network:** requests send only the contract fields, time out (lookup 2 s, activate 10 s) and are validated against zod schemas.

## Known limitations

- Not yet run on a physical iPhone (camera, Face ID, Keychain, sound, haptics) or Android, and not yet installed from TestFlight. The release process is in `docs/release/testflight-checklist.md`.
- API success shapes are confirmed live (task 6.1); error statuses come from the backend source and were not exercised live.
- No manual tag-ID entry, no scan upload, no membership expiry or second contact display (V1 scope; see the plan).
- Sync runs only while the app is in the foreground (iOS gives no reliable background schedule).
- The stuck `xcodebuild -runFirstLaunch` / CoreSimulator version mismatch noted in the plan may need an Xcode first-launch repair.
