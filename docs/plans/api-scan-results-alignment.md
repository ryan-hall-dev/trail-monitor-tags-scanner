# API scan results alignment
Status: done
Branch: feature/api-scan-results-alignment (branch from `feature/testflight-release`; Ryan pushes and merges)

## Goal

Make the app work against dad's updated backend (commits `df2f61c` "Set Club Cluster" and `d640414` "Club Cluster creation", read 2026-12-18) and show his scan reasons on screen. Without this the roster download fails: the app requires `meta.club_name`, and the API now sends `meta.club_cluster` and `meta.clubs`.

Source: `docs/feedback/2026-12-18-dad-api-and-flow-feedback.md` items 1 and 2 (wording only). The Home flow and the damaged-QR camera hint are a separate plan.

## Scope

### In

- Wire format changes (verified from dad's source, not yet from a live run):
  - Activation: `club_name` is replaced by `club_cluster {id,name}` and `clubs [{id,name}]`.
  - Roster `meta`: `club_name` is replaced by `club_cluster` and `clubs`. Rows and lookup keep `club_name` per rider.
  - Lookup 200 and roster rows gain `result` and `reason`.
- Show the exact reason on Expired / Revoked screens (lookup and offline roster).
- 404 `tag_not_found` becomes the Invalid QR screen titled "Tag not found".
- 403 now means "scanner's cluster has no active clubs": new copy.
- The cluster name replaces the single club name in the header, Settings and onboarding.
- Roster table stores the reason (migration 3).
- Fixtures, fake API, test QR sheet, tests, Maestro flows, docs and the live-check report updated.

### Out

- Home flow, auto-return, damaged-QR camera hint (next plan).
- Merging Expired/Revoked into one Invalid screen (decided against).
- Storing the reason in scan history (no history migration).
- Reading error response bodies (the rule "only the status is read" stays).
- Any backend change; a new TestFlight build (a later `/release`).

## Decisions

- **Screens stay five** (valid, expired, revoked, unable_to_verify, invalid_qr). Decided by Ryan 2026-12-18.
- **`tag_status` drives the screen; `reason` only drives the detail line.** An unknown `reason` with a known `tag_status` shows the generic line ("Tag expired" / "Tag revoked"). An unknown `tag_status` still fails safe to Unable to verify (`unrecognised_status`). `result` is not parsed at all (YAGNI).
- **Reason lines** (replace today's detail line on Expired/Revoked; Valid unchanged):

  | reason | status | line |
  |---|---|---|
  | `expired` | expired | Tag expired |
  | `not_yet_valid` | expired | Not valid yet |
  | `rider_inactive` | revoked | Subscription not active |
  | `rider_cancelled` | revoked | Rider cancelled |
  | `tag_revoked` | revoked | Tag revoked |
  | `tag_damaged` | revoked | Tag damaged. Ask the club. |

  Name and Emergency details stay available on both screens, as today.
- **404 `tag_not_found` online** is a yellow Invalid QR screen titled "Tag not found" ("This tag isn't registered with the clubs on this scanner."). A malformed QR keeps its current title. This is carried by a new `ScanResult.invalidQrCause` (`'not_a_tmt_code' | 'tag_not_found'`), not stored in history. A 404 never touches the offline roster (online answer is authoritative; no Sync now button). History keeps `qr_id ''`, no reason, and its Invalid QR row copy becomes neutral ("Invalid QR"). An unknown tag offline stays "Not on the offline roster" (Unable to verify, Sync now).
- **Lookup 422 `invalid_qr`** is not mapped: the app already rejects anything that is not 64 hex before calling (test added that the parser matches the backend's case-insensitive 64-hex rule).
- **Activation tolerance:** the activation `club_cluster` is `.nullish()` and `clubs` is ignored, so a shape problem never fails an activation whose one-time code is already spent (test added).
- **403** copy: "No active clubs", "This scanner has no active clubs. Ask your platform admin." Still never wipes, never falls back to the roster. The internal identifiers (`ClubInactiveError`, reason `club_inactive`) stay, because the history table's CHECK constraint lists that reason and renaming would force a table rebuild. Comments and docs say "cluster has no active clubs".
- **401** (both `device_revoked` and `scanner_not_authorized`) is still the only wipe, status only.
- **Cluster name:** the internal field and selector names stay `clubName` (`RosterDownload.clubName`, `DeviceActivation.clubName`, `selectClubName`, `roster_meta.club_name`); they now hold the cluster name, with a short code comment saying so. This keeps every phase compiling on its own and avoids touching header, history, scanner and onboarding screens. Only the Settings row label changes, to **"Club cluster"**. Per-rider club names on results are unchanged. The header cluster name is empty until the first sync after migration 3.
- **Roster migration 3**: `ALTER TABLE roster_entries ADD COLUMN reason TEXT` plus clearing `roster_entries` and `roster_meta` so the next sync fills reasons (no offline rows without reasons). `club_name` columns stay (SQLCipher `DROP COLUMN` support unverified); `roster_meta.club_name` now holds the cluster name (code comment), rows keep the rider's club.
- **Schema strictness:** `result` and `reason` are free text with `.nullish()`, so one odd row never drops a roster row. roster `meta.club_cluster.name` is required (fail fast, ContractError) since the app has no other source for it. Old `meta.club_name` is not accepted (dev API only, no shipped users).
- **Contract status in docs:** shapes marked "verified from source 2026-12-18"; they become "confirmed live" only after `npm run test:live` passes (task 5.2, needs dad).

## Tasks

### Phase 1 — Types and API layer
- [x] 1.1 New wire schemas and types, with their tests — agent: implementer · files: `mobile/src/domain/types.ts` (add optional `TagReason`, `ScanResult.tagReason?`, `ScanResult.invalidQrCause?`, `RosterEntry.reason?`; all additive so the tree still compiles), `mobile/src/api/schemas.ts` (cluster name read into the existing `clubName` fields; update the comments at ~line 54), `mobile/src/api/ApiClient.ts` (`TagLookupResult.reason?`), `mobile/src/api/errors.ts` (403 comments and message "The club is not active" → no active clubs), `mobile/__tests__/api/schemas.test.ts`, `mobile/__tests__/api/errors.test.ts`, `mobile/__tests__/api/HttpApiClient.test.ts`, `mobile/__tests__/api/backendContract.test.ts`, `mobile/__tests__/scan/payload.test.ts` (64-hex rule matches backend, only if that test file exists)

### Phase 2 — Storage, session, fakes (parallel; no shared files)
- [x] 2.1 Roster storage: migration 3, `reason` and cluster name in the repository — agent: implementer · files: `mobile/src/storage/database.ts`, `mobile/src/storage/rosterRepository.ts` (persist and read `reason`; comment that `roster_meta.club_name` holds the cluster name), `mobile/__tests__/storage/database.test.ts` (user_version 3; v2→v3 with data: history rows survive, roster tables empty), `mobile/__tests__/storage/rosterRepository.test.ts`
- [x] 2.2 Settings wording and 403 message (no signature changes, so independent of 2.1) — agent: implementer · files: `mobile/src/features/settings/settingsPresentation.ts` (403 message → "No active clubs…"), `mobile/src/features/settings/SettingsScreen.tsx` (row label "Club cluster"), `mobile/src/session/rosterSync.ts` (comment only), `mobile/__tests__/features/settings/settingsPresentation.test.ts`, `mobile/__tests__/features/settings/SettingsScreen.test.tsx`, `mobile/__tests__/session/sync/rosterSync.test.ts` (403 case wording), `mobile/__tests__/logging/logger.test.ts` (only if it asserts the old wording)
- [x] 2.3 Fake API, fixtures, QR sheet, live-check report — agent: implementer · files: `mobile/src/api/fake/fixtures.ts`, `mobile/src/api/fake/FakeApiClient.ts`, `mobile/src/features/scanner/demoDebugScanDeepLink.ts`, `mobile/scripts/generate-test-qr-sheet.ts`, `mobile/__tests__/api/fixtures.test.ts`, `mobile/__tests__/api/FakeApiClient.test.ts`, `mobile/__tests__/api/testQrSheet.test.ts`, `mobile/__tests__/features/scanner/nativeIntent.test.ts`, `mobile/__tests__/live/apiContract.live.test.ts` (print the new fields' shapes, never values). Fixtures: one tag per reason (replacing `cancelled`), a "tag not found" payload, cluster meta. Keep one unrecognised-`tag_status` fixture for the fail-safe.

### Phase 3 — Scan logic and screen wording (parallel; no shared files)
- [x] 3.1 Verification engine — agent: implementer · files: `mobile/src/scan/verifyScan.ts` (also a test that `scan.*` logs carry only constant codes, never wire reason text, and that `api.roster_invalid_rows_dropped` stays count-only), `mobile/__tests__/scan/verifyScan.test.ts`, `mobile/__tests__/scan/verifyScan.integration.test.ts`. Online `TagNotFoundError` returns `invalid_qr` with `invalidQrCause: 'tag_not_found'`, `qrId ''` stored; copy `reason` from lookup and roster rows into `tagReason`; update the header comment; offline unknown stays `unable_to_verify`.
- [x] 3.2 Result panel and history copy — agent: implementer · files: `mobile/src/features/scan-result/scanResultCopy.ts`, `mobile/src/features/scan-result/ScanResultPanel.tsx` (wire `tagReason` into the detail line), `mobile/src/features/history/HistoryScanRow.tsx` (`club_inactive` label → "No active clubs"; Invalid QR text neutral), `mobile/__tests__/features/scan-result/ScanResultPanel.test.tsx`, `mobile/__tests__/features/history/HistoryScreen.test.tsx`, a new copy test for the reason table and VoiceOver announcement. Reason lines per Decisions; "Tag not found"; "No active clubs"; remove "Tag not recognised" (online); keep the offline wording. VoiceOver announcement includes the reason line, and the reason is text, never colour only.

### Phase 4 — Docs and e2e (parallel; no shared files)
- [x] 4.1 Maestro flows — agent: implementer · files: `mobile/.maestro/scanning/status-panels.yaml`, `mobile/.maestro/scanning/offline-fallback.yaml`, `mobile/.maestro/scanning/history-to-ice.yaml`, `mobile/.maestro/onboarding-security/activate-success.yaml`, `mobile/.maestro/scanning/README.md`, `mobile/.maestro/_shared/README.md`. Update the assertions at status-panels lines ~80-84, ~100, ~116 ("Unrecognised tag status", "Tag not recognised"). Run the affected flows in the Simulator.
- [x] 4.2 Contract docs — agent: general · files: `docs/plans/scanner-app-discovery.md` (contract table lines ~114-129, Q30), `docs/plans/scanner-app-v1.md` (reason union, status mapping, 403 and 404 wording; add a dated note rather than rewriting history), `DESIGN.md` (Result panel lines ~105-110: reason lines, "Tag not found", "No active clubs"), `CLAUDE.md` (API errors bullet and verified date), `mobile/README.md` (lines ~59, 72), `docs/feedback/2026-12-18-dad-api-and-flow-feedback.md` (mark items 1 and 2 as planned/done), `docs/ROADMAP.md` (status). Do not mark "confirmed live".

### Phase 5 — Verify
- [x] 5.1 Run `npm run check` and a Simulator pass (demo build) through each fixture: valid, each reason, tag not found, no active clubs, malformed QR, offline unknown, history rows, Settings and header cluster name; capture notes in the Log — agent: implementer · files: none (log in this plan only)
- [x] 5.2 Live contract check — **needs Ryan and dad**, not run by an agent: dad redeploys the new backend to the dev API and issues a new one-time activation code; Ryan runs `npm run test:live` (env only). Update docs from "verified from source" to "confirmed live" afterwards. Error statuses (401/403/404) are still exercised only if dad can provide a revoked device and a no-active-clubs cluster; otherwise they stay "from source".

## Sessions

- [x] Session 1 — Align app with scan results API: phases 1-5.1 · after: none · run: `/build-feature api-scan-results-alignment`

## Test plan

- Tools: `npm run check` (typecheck, lint, Jest), Maestro flows on the Simulator (`npm run e2e:build`, `npm run e2e:test`), and the demo build in the Simulator.
- Unit: schemas (new shapes, old `meta.club_name` rejected, unknown reason tolerated, null reason), error table, verifyScan (every reason online and offline, tag not found, 403, unknown tag_status fail-safe, unknown reason with known status), copy table, History rows, migration 3 (from v2 with data, user_version 3, reason round-trip).
- Critical flows: device wipe on 401 still the only wipe (regression test kept); a 403 never wipes and never uses the roster; roster sync with the new meta.
- E2E: Maestro status-panels, offline-fallback, history-to-ice, activate-success updated and run.
- Privacy regression: no personal data on Invalid QR "Tag not found" or "No active clubs"; logs contain no reason text beyond constant codes (check `logger` calls).
- Known limitation (not a bug): History keeps no reason, so reopening an Expired/Revoked scan from History shows the generic line.
- Live: task 5.2 (manual, depends on dad).
- Demo sentinel: run `scripts/check-no-demo-in-prod.sh` since fixtures change.
- No tooling skipped.

## Release safety

- Backup: the roster is re-downloadable; scan history is untouched by migration 3 (only `roster_entries` gains a column and `roster_entries` / `roster_meta` are cleared). No backup needed.
- Rollback plan: revert the branch. An installed build that already ran migration 3 cannot run an older app (database newer than app: fail fast). Fix: wipe and re-activate, or reinstall. Only internal testers are affected.
- Operational note: install the update while online, never mid-event; upgrading removes the offline roster until the first sync.
- Recovery steps: after the update the app has no offline roster until the first sync. It shows "No offline roster" until the app is online. Sync needs the new backend deployed; against the old backend the roster download fails with a contract error and the old stored roster is gone.
- Post-release verification: after dad's backend is deployed, run task 5.2, then a manual activate, sync, scan of a valid tag and an expired tag on a device before building TestFlight build 2.

## Log

- 2026-12-18 Phases 1-2 done (types/schemas, migration 3, settings wording, fixtures). Full `npm test` 72 suites / 1287 tests green after 2.3. Note: no demo scenario yet for 403 "No active clubs" (needed for 5.1; demo-controls files).
- 2026-12-18 Phase 3 done (verifyScan tagReason/invalidQrCause; copy table, Tag not found, No active clubs). Reviewer on phases 1-2: no blockers; fixed non-string reason tolerance. `npm run check`: 73 suites, 1353 tests pass.
- 2026-12-18 Phase 4 done: Maestro flows updated (status-panels, history-to-ice, activate-success, plus smoke/activate, passcode-required, activate-rejected, lock-and-unlock, revoked-wipe for the cluster name) and all pass in the Simulator (iPhone 17 Pro Max, demo build); docs updated, nothing marked "confirmed live".
- 2026-12-18 Phase 5.1: `npm run check` 73 suites / 1353 tests pass, `npm run format:check` clean, `scripts/check-no-demo-in-prod.sh` passes. Simulator coverage came from the Maestro flows (valid, each reason, tag not found, malformed QR, offline unknown, history rows, cluster name in header). NOT walked in the Simulator: 403 "No active clubs" (no demo scenario exists; covered by unit tests only) and the Settings "Club cluster" row (unit tests only).
- 2026-12-18 Open: task 5.2 live contract check needs Ryan and dad (new dev backend + one-time activation code); new shapes remain "verified from source" until then. Maestro `assert-no-personal-data` subflow does not list the new fixture rider names (not run on those panels).
- 2026-12-21 Task 5.2 done: `npm run test:live` against dad's dev API passed. Activate (HTTP 201, includes club_cluster and clubs), roster (HTTP 200, 3 entries, new fields incl. reason/tag_status/club_name, cluster in meta, test tag found) and lookup (HTTP 200, tag_status valid, ICE present) all MATCH the zod schemas. Success shapes now confirmed live. Error statuses (401/403/404) were NOT exercised live and stay "from source".
