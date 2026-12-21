# Trail Monitor Tags: Scanner App

Global rules in `~/.claude/CLAUDE.md` and the `/co-founder` skill apply. This file holds project specifics only.

## What this is

An iPhone (Android-ready) Expo / React Native scanner app for Trail Monitor Tags. Marshals, entrance staff and responders scan a rider's QR tag, see whether it is valid within ~2 s, and reach the rider's emergency contact, online or offline.

## Split with "dad's backend"

- The Trail Monitor Tags platform (owned by Ryan's dad) owns riders, tags, clubs, device activation codes and revocation.
- This app only consumes the API contract (activate, tag lookup, roster download) documented in `docs/plans/scanner-app-discovery.md` (plus report-tag, see `docs/plans/report-tag.md`).
- The backend stores no scans. Scan history is device-only.
- Never change or assume backend behaviour beyond that contract. The shapes and error statuses were verified from the backend source on 2026-12-17; the live run (task 6.1, 2026-12-17) confirmed the success shapes of activate, roster and lookup and the tag hashing. The report-tag live run (task 5.2, 2026-12-21) confirmed report-damage `reported`, `already_reported`, 404 and 422, and the roster `inventory_number` field (task 6.2). All other error statuses (401, 403, 409, activate and lookup errors) were not exercised live. Keep `// ASSUMED` only on what is still unconfirmed (live DB/RLS behaviour).

## Commands (run from `mobile/`)

- `npm run typecheck`, `npm run lint`, `npm test`
- `npm run check`: typecheck + lint + test (run before every commit); `npm run format` / `format:check` (Prettier)
- `npm run e2e:build`: build the e2e (demo, Release) app for the Simulator; `npm run e2e:test -- <udid> <flow-or-dir>`: run Maestro flows (see `mobile/scripts/e2e/README.md`)
- `npm run ios`: dev build in the Simulator (no Expo Go; SQLCipher needs a dev build)
- `npm run ios:e2e`: Release build with the demo variant, for e2e
- `npm run release:ios:archive`: local production archive for TestFlight. Needs `APPLE_TEAM_ID`, `IOS_BUILD_NUMBER`, `EXPO_PUBLIC_API_BASE_URL` in the shell env only. Never uploads. Shares `ios/` with the dev/e2e scripts, so never run them concurrently
- `npm run test:live`: live API contract check (plan task 6.1), never part of `npm test`/`check`. Needs `TMT_LIVE_API_BASE_URL`, `TMT_LIVE_ACTIVATION_CODE` (one-time; spent by the single activate call) in the shell env only; fails fast if either is missing. `TMT_LIVE_TEST_QR_TEXT` (64 hex) is optional: unset skips the lookup step and the roster tag-hash check. Run `-- apiContract` and `-- reportTag` separately, each spends a code. Prints statuses and field shapes, never values
- Maestro flows: `mobile/.maestro/`

## Folder map

- `Brand/`: logos and brand assets
- `docs/`: `plans/` (feature plans), `decisions/` (ADRs), `design/`, `ROADMAP.md`
- `DESIGN.md`: UI design system (source of truth for UI)
- `mobile/`
  - `app/`: expo-router routes
  - `src/`: `api`, `storage`, `scan`, `session`, `feedback`, `settings`, `theme`, `components`, `features`, `domain`, `logging`
  - `__tests__/`: tests (`features/<name>/**` for screens)
  - `.maestro/`: e2e flows
  - `scripts/`: tooling, incl. `check-no-demo-in-prod.sh`

## Rules (MUST)

- **No PII in logs** (tokens, QR IDs, names, phone numbers). Log only through the central logger in `mobile/src/logging`.
- **Demo mode** is enabled only via an inline `require` gated on `process.env.EXPO_PUBLIC_DEMO_MODE === '1'`. Never top-level import fake or fixture code. The production bundle must pass the sentinel grep in `mobile/scripts/check-no-demo-in-prod.sh`.
- **Activation codes** come only from env at runtime/test time. Never commit them (code, fixtures, docs, Maestro flows).
- **Run `npm run check`** before commits.
- **UI follows `DESIGN.md`** (tokens, components, light/dark).
- **Storage (ADR 0001):**
  - Auth token, scanner UUID and the random DB key (hex, passed as `x'…'`) live in SecureStore with `WHEN_UNLOCKED_THIS_DEVICE_ONLY`.
  - A first-run flag in kv-store detects reinstall (the Keychain survives uninstall) and clears stale Keychain items.
  - Roster and history live in the SQLCipher DB. Fail fast if `PRAGMA cipher_version` is empty.
  - Settings live in the kv-store with no PII.
  - A wipe (expiry, revocation, deactivation) deletes the DB file and the key.
- **API errors:** one mapping table in `mobile/src/api/errors.ts` (shapes verified from backend source 2026-12-18, dad commits df2f61c and d640414; report-damage 404 and 422 confirmed live 2026-12-21, plan task 5.2; 401, 403, 409 and the other endpoints' error statuses never exercised live). Only the status is read, never the body. 401 is the only wipe; 403 means the scanner's cluster has no active clubs (no wipe); 404 is "Tag not found". Responses are zod-validated and wrapped in `data`.
- **Production builds** need `APPLE_TEAM_ID`, `IOS_BUILD_NUMBER` and `EXPO_PUBLIC_API_BASE_URL` in the env; `app.config.ts` throws otherwise. The device name sent on activation is the generic model name.
- **Never send rider data, GPS or scan records to the backend.** The only data the app sends beyond the activate/lookup/roster contract is the report-tag request: a printed inventory number and a reason (damaged/lost/stolen) to `POST /api/v1/tags/report-damage`. Exactly those two body fields; never log them.

## Pointers

- Plan: `docs/plans/scanner-app-v1.md` (discovery: `docs/plans/scanner-app-discovery.md`)
- Roadmap: `docs/ROADMAP.md`
- Release: `docs/release/testflight-checklist.md`
- ADRs: `docs/decisions/0001-offline-roster-storage.md`, `docs/decisions/0002-api-client-and-demo-mode.md`, `docs/decisions/0003-local-xcode-archive-release.md`
- Design: `DESIGN.md`
