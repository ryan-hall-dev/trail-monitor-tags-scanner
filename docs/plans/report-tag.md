# Report a tag (damaged, lost, stolen)
Status: done
Branch: feature/report-tag (branch from `feature/home-scan-flow`, which this builds on; Ryan pushes and merges)

## Goal

A marshal can report a damaged, lost or stolen tag from the app. The app sends the printed inventory number and a reason to `POST /api/v1/tags/report-damage`; the backend revokes the QR immediately and queues a replacement for platform staff. Step 2 adds a roster search so lost/stolen riders (inventory number unknown) can be found by name.

Source and dad's replies: `docs/feedback/2026-12-21-dad-damaged-tag-reporting.md`.

## Scope

### In

- **Session 1 (step 1), report by inventory number:**
  - Home gets a secondary **Report a tag** button under Scan.
  - New root route `app/report-tag.tsx`: inventory number field (uppercase, `TM-` + digits, validated client-side), reason as three radio rows (Damaged, Lost, Stolen; none preselected), **Continue**.
  - Confirm step shows the typed number and the reason, plus a consequence line ("This revokes the tag now. The rider needs a replacement."), and **Send report** (destructive) / **Back**. Send is disabled while a request is pending; the request is aborted on unmount.
  - Result states, chosen from the error class and `failureKind`, never from a body:
    - `reported` / `already_reported` (an unknown `status` string is a contract error, never shown as success).
    - `NetworkError` `connection_failed`: "Report not sent. Connect and try again." No separate reachability check.
    - `NetworkError` `timeout` or `server_error`: "The report may have been received. Try again; repeating is safe."
    - `NetworkError` `rate_limited`: "Too many attempts. Try again shortly."
    - `ContractError` (`unexpected_status`): "Something went wrong. The tag may not be blocked. Try again or contact the platform admin."
    - 404 not found, 409 combined message, 422 invalid number, 403 no active clubs, 401 revoked device (existing wipe).
  - Buttons: form has a ghost **Cancel**; a failure result has **Close** (never "Cancel") plus **Try again** (offline, may-have-been-received, rate limited, unknown), **Edit number** (invalid number, not found) or no action (conflict, no active clubs).
  - No result state ever claims the tag is blocked unless the response was `reported` or `already_reported`.
  - API client method `reportTag`, zod schema, error mapping, demo fake, tests, Maestro flows, DESIGN.md, privacy/release docs.
- **Session 2 (step 2), find rider in roster** (blocked on dad adding `inventory_number` to roster rows): roster column + migration, name search (substring, club shown to tell riders apart), selecting a rider fills the inventory number and goes to the confirm step; the confirm screen shows rider name and club when the roster holds the number. Session 1 has no roster code at all.

### Out

- Sending name, phone, club or any rider data to the backend (project rule).
- Report by Club ID + Club Member Number for riders not in the roster (parked, needs backend). Hint text only: "Rider not in the roster? Let them continue and contact Trail Monitor."
- Device-side record of reports (no history entry, no DB change for the report itself).
- Auto-retry of the POST; the `missing` reason; draft persistence across the app lock.
- Showing "reported" status on tag lookup (dad has not said what lookup returns after a report).
- A new TestFlight build (later `/release`).

## Decisions

- **Entry point: Home button** (Ryan). Secondary variant: DESIGN.md keeps Scan as the only primary action. Uses `router.navigate` like Scan.
- **Reasons: Damaged, Lost, Stolen**, no default (Ryan). The app never sends `missing`.
- **No device-side report log** (Ryan). The backend holds the record.
- **Roster match on confirm: yes when found** (Ryan), built entirely in session 2 (task 7.1). Local lookup only. Not found in roster: show "Not in your roster" and still allow sending.
- **Gate roster features on dad** (Ryan). Step 1 ships first with a plain confirm and no roster code. Session 2 stays `blocked` until dad confirms `inventory_number` is in roster rows; mark it `// ASSUMED` until seen live.
- **Do not ship session 1 to TestFlight users** until one live report on the dev API with a throwaway tag has passed, with Ryan's explicit OK (task 5.2). The backend is untested and a report revokes a real tag.
- **409 gets one combined message** (Ryan): "This tag was already replaced, or already reported with a different reason. Contact the platform admin." Status-only rule kept; new outcome `tag_conflict` in `errors.ts`. Ask dad for distinct statuses as a nice-to-have.
- **404 wording stays generic**: "Tag not found for this device's clubs" (a tag in another cluster also returns 404).
- **No auto-retry.** A timed-out POST is ambiguous; a repeat is safe (`already_reported`), so the marshal retries by tapping.
- **401 is still the only wipe**; copy the `useScanFlow` handling (`DeviceRevokedError` then `wipeDevice('revoked')`).
- **Input validation:** client rule is only "starts with `TM-` and has at least one character after it" (trim, uppercase) until dad confirms the format (example `TM-00000001`). Kept in one constant; the backend 422 does the rest.
- **App lock mid-entry loses the form** (route is under the lock gate). Accepted; documented.
- **Routing:** `report-tag` is listed in `ROOT_ROUTE_SCREEN_NAMES.tabs` (`src/app-shell/rootRouteScreens.ts`) so it is lock-gated; enforced by `__tests__/app/rootRouteScreens.test.ts`.
- **UI:** no design-tool export; built from DESIGN.md. No new text-input component (reuse the raw `TextInput` pattern from `app/(onboarding)/activate.tsx`), radio rows as in Settings Appearance, confirm as a screen state (not `Alert`), result as the centred layout of `CentredMessageScreen`.
- **Privacy:** the app now sends an inventory number and a reason. Still no rider data, GPS or scan records. Wording in CLAUDE.md, README, privacy policy draft and App Store metadata is updated; the App Privacy label answer (identifier) is for Ryan and dad to confirm before the next release.
- **Logging:** never log inventory numbers or names. Log only the outcome class.

## Tasks

### Phase 1 — API layer (contract, errors, HTTP client)
- [x] 1.1 Add `ReportTagRequest`/`ReportTagResult` and `reportTag` to the `ApiClient` interface; `API_PATHS.reportTag`, wire body builder (exactly `inventory_number` and `reason`) and `reportTagResponseSchema` (open `status`; unknown value is a `ContractError`, only `reported`/`already_reported` succeed); `'reportTag'` endpoint name, 401/403/404/409/422 rows (409 only for this endpoint) and `tag_conflict` outcome plus error class; header comments. `HttpApiClient.reportTag` (bearer, JSON, ~10 s timeout in the per-endpoint map, `AbortSignal` supported, no retry). Tests: schema (success, repeat, unknown status), error table incl. lookup and roster still mapping 409 to `unexpected_status`, `HttpApiClient` URL/method/bearer/exact body keys/timeout/per-status mapping, `backendContract`. One task so typecheck stays green — agent: implementer · files: `mobile/src/api/ApiClient.ts`, `mobile/src/api/schemas.ts`, `mobile/src/api/errors.ts`, `mobile/src/api/HttpApiClient.ts`, `mobile/__tests__/api/schemas.test.ts`, `mobile/__tests__/api/errors.test.ts`, `mobile/__tests__/api/HttpApiClient.test.ts`, `mobile/__tests__/api/backendContract.test.ts`

### Phase 2 — Demo client and stubs
- [x] 2.1 Demo `FakeApiClient.reportTag` via `simulateAuthenticatedTransport`. Fixture numbers (deterministic, for Jest and Maestro): `TM-00000001` reported then `already_reported`, `TM-00000404` gives 404, `TM-00000409` gives 409, `TM-00000422` gives 422, `TM-00000503` gives a server error, any other `TM-` number reports. Fixtures; `lazySharedApiClient` delegate in `AppShellProvider` plus a test; fix the `ApiClient` stubs in `__tests__/scan/verifyScan.test.ts`, `__tests__/features/onboarding/activateScreen.test.tsx`, `__tests__/features/onboarding/onboardingFlow.test.tsx`, `__tests__/session/session/deviceSession.test.ts`, `__tests__/session/sync/rosterSync.test.ts`; fake tests. Demo code stays behind the inline-require gate — agent: implementer · files: `mobile/src/api/fake/FakeApiClient.ts`, `mobile/src/api/fake/fixtures.ts`, `mobile/src/app-shell/AppShellProvider.tsx`, `mobile/__tests__/api/FakeApiClient.test.ts`, the five stub test files listed

### Phase 3 — Screens
- [x] 3.1 Report screen: route `app/report-tag.tsx`, feature folder `mobile/src/features/report-tag/**` (`ReportTagScreen`; `useReportTag` hook: 401 wipe mirroring `useScanFlow` (only 401 wipes, tested for 403/404/409), double-tap guard, abort on unmount; validation constant; message constants incl. the 409 text; form/confirm/result states per Scope; no roster code), register the route in `rootRouteScreens.ts`; tests include a spy on the central logger asserting no log argument contains the typed number, on success, error and 401 paths; tests under `mobile/__tests__/features/report-tag/**` and `rootRouteScreens.test.ts`. DESIGN.md: `Button` (primary, secondary, destructive, ghost), `Card`, `InfoRow`, `ScreenHeader`, tokens `danger`, `border`, `focusRing`, spacing `md`/`lg`, 48 pt controls, Dynamic Type, VoiceOver error announcements — agent: implementer · files: `mobile/app/report-tag.tsx`, `mobile/src/features/report-tag/**`, `mobile/src/app-shell/rootRouteScreens.ts`, `mobile/__tests__/features/report-tag/**`, `mobile/__tests__/app/rootRouteScreens.test.ts`
- [x] 3.2 Home: secondary **Report a tag** button (testID `home-report-tag-button`, leading icon) after Scan; test — agent: implementer · files: `mobile/src/features/home/HomeScreen.tsx`, `mobile/__tests__/features/home/HomeScreen.test.tsx`

### Phase 4 — E2E and docs
- [x] 4.1 Maestro flows in demo mode using the fixture numbers from 2.1: happy path (damaged), already reported, not found (404), conflict (409), validation error, lock while on the screen (offline stays in Jest, no demo offline toggle); new folder README; selectors table and `visual-tour` updated — agent: implementer · files: `mobile/.maestro/report-tag/**`, `mobile/.maestro/_shared/README.md`, `mobile/.maestro/visual-tour.yaml`
- [x] 4.2 DESIGN.md: new "Report a tag" section and the Home screen paragraph; add the endpoint row and the new error statuses (from dad, not exercised live) to the discovery contract; short note in ADR 0002 — agent: general · files: `DESIGN.md`, `docs/plans/scanner-app-discovery.md`, `docs/decisions/0002-api-client-and-demo-mode.md`
- [x] 4.3 Privacy wording: the rider-data rule in `CLAUDE.md` and `README.md`, `docs/plans/scanner-app-v1.md` line on request contents, `docs/release/privacy-policy-draft.md`, `docs/release/app-store-metadata.md` (flag the App Privacy identifier question for Ryan/dad); check the privacy manifest in `mobile/app.config.ts` only (report, do not change) — agent: general · files: `CLAUDE.md`, `README.md`, `docs/plans/scanner-app-v1.md`, `docs/release/privacy-policy-draft.md`, `docs/release/app-store-metadata.md`
- [x] 4.4 Draft the message to dad: add `inventory_number` to roster rows (needed for session 2 and the confirm match), real inventory number format, optional distinct 409 statuses, what lookup shows after a report — agent: general · files: `docs/feedback/2026-12-21-dad-roster-inventory-number-request.md`

### Phase 5 — Verify (session 1)
- [x] 5.2 Live check (Ryan runs or approves): one report on dad's dev API with a throwaway tag, confirm the dashboard task and that a repeat gives `already_reported`; record the real error statuses seen; gate for any TestFlight build — agent: researcher · files: none (needs Ryan's OK and env vars in the shell only)
- [x] 5.1 `npm run check`, `format:check`, `scripts/check-no-demo-in-prod.sh`, `npm run e2e:build`, run all new Maestro flows plus smoke and scanning on the Simulator; report results, fix nothing silently — agent: implementer · files: none (report only; fixes go back to the owning task)

### Phase 6 — Roster inventory number (session 2, blocked on dad)
- [x] 6.1 (rebase on session 1 first) Optional `inventory_number` on `rosterRiderSchema`, `inventoryNumber?` on `RosterEntry`; append migration (add column, index, clear roster and meta to force a re-sync); `replaceRoster` insert and row mapper; `findByInventoryNumber`, `searchByRiderName` (case-insensitive substring, limited); demo roster fixtures; tests, incl. migration — agent: implementer · files: `mobile/src/api/schemas.ts`, `mobile/src/domain/types.ts`, `mobile/src/storage/database.ts`, `mobile/src/storage/rosterRepository.ts`, `mobile/src/api/fake/fixtures.ts`, `mobile/__tests__/storage/**`, `mobile/__tests__/api/schemas.test.ts`
- [x] 6.2 Verify live: dad's dev API roster row includes `inventory_number`; record result, remove `// ASSUMED` — agent: researcher · files: none

### Phase 7 — Find rider (session 2)
- [x] 7.1 "Find rider" mode in the report screen: name search (reads the roster through the repository added in 6.1), results show name and club, selecting fills the number and goes to confirm; confirm shows roster match; "Rider not in the roster?" hint; sync-first note when online — agent: implementer · files: `mobile/src/features/report-tag/**`, `mobile/__tests__/features/report-tag/**`

### Phase 8 — E2E, docs, verify (session 2)
- [x] 8.1 Maestro flows for search to confirm to report, and not-in-roster — agent: implementer · files: `mobile/.maestro/report-tag/**`
- [x] 8.2 DESIGN.md Report section update; discovery contract roster table row; plan Log — agent: general · files: `DESIGN.md`, `docs/plans/scanner-app-discovery.md`
- [x] 8.3 `npm run check`, format, no-demo grep, `e2e:build`, Maestro — agent: implementer · files: none (report only)

## Sessions

- [x] Session 1 — Report by inventory number (built; live check passed 2026-12-21, dashboard and old-QR confirmation pending dad): phases 1-5 · after: none · run: `/build-feature report-tag --session 1`
- [x] Session 2 — Find rider in roster (built and live roster check passed 2026-12-21): phases 6-8 · after: 1, and dad's roster change (blocked until then) · run: `/build-feature report-tag --session 2`

## Test plan

- Jest (`npm test`): schema, error table, `HttpApiClient` per status (401, 403, 404, 409, 422, other becomes generic), fake client, screen states (validation, confirm, each result, offline, 401 wipe), Home button, `rootRouteScreens`; session 2 adds migration and search.
- Critical flows (data write, permissions): integration tests of `useReportTag` against the fake client for report, repeat and each error; assert nothing but `inventory_number` and `reason` is in the request body; assert nothing is logged.
- Maestro in demo mode on the Simulator (see 4.1, 8.1).
- `npm run check` and `format:check`, `check-no-demo-in-prod.sh`, then `/quality-check`.
- Run the app in the Simulator and walk Home to report to result in light and dark, at large Dynamic Type, with VoiceOver announcements.
- **Not tested by us:** the real backend. Dad says the endpoint is built but not tested. A live check would revoke a real tag on the dev API, so it is optional and needs Ryan's explicit OK and a throwaway tag (not part of `npm test`). Until then the error statuses stay marked as from dad, not exercised live.

## Release safety

- Backup: none needed in the app; session 2's migration clears the local roster only (re-downloaded on next sync).
- Rollback plan: revert the branch. A backend revocation cannot be undone by the app; platform staff reissue the tag.
- Recovery steps: wrong tag reported by typo means dad's team issues a replacement. The confirm screen (and, in session 2, the roster match) is the guard.
- Post-release verification: on TestFlight, report one throwaway tag on the dev API; confirm the platform dashboard shows the replacement task; confirm the device rejects the old QR after a roster sync. Other devices keep showing Valid until they sync; docs state this.

## Log

- 2026-12-21 Session 1 built (tasks 1.1-4.4, 5.1 done). Reviewer: no blockers; fixed failure-result "Cancel" -> "Close", added "Edit number" for 404/422 and no retry for 409/403, confirm announcement, wrapped a comment. Added form-step Cancel (no header back, swipe-back off). Checks: `npm run check` 79 suites / 1536 tests pass, `format:check` clean, `check:no-demo` pass, `e2e:build` ok. Maestro on Simulator: report-tag 6/6, smoke 3/3, scanning 12/12 (`hideKeyboard` fails on the report form in the Simulator, so flows use a tap-title helper). Not done: 5.2 live check on dad's dev API (needs Ryan's explicit OK and a throwaway tag); do not ship to TestFlight before it. Open: App Privacy "identifier" question (Ryan/dad). Not run by hand: VoiceOver, large Dynamic Type, dark mode on device.
- 2026-12-21 Task 5.2 live check passed on dad's dev API (`npm run test:live -- reportTag`, new `mobile/__tests__/live/reportTag.live.test.ts`, run by Ryan in their own shell with a one-time code and the throwaway tag). Confirmed live: activate 201; first report 200 `reported`; repeat 200 `already_reported`; success body also carries `inventory_number`, `reason`, `tag_status`, `rider_status` (schema ignores the extras); non-existent number 404 with a JSON body (`TagNotFoundError`); malformed number 422 with `errors.inventory_number` (maps to the generic 422 outcome by design). Not exercised live: 401, 403, 409. A first attempt against a stale Expose tunnel URL got a non-JSON 404 on activate (no report sent); the dev URL is the Cloudflare one. Still open: dad to confirm the dashboard replacement task and that scanning the old QR now shows revoked, and the App Privacy "identifier" question. The TestFlight gate for the report endpoint is met, subject to Ryan's OK. Session 2 stays blocked on dad's `inventory_number` roster change.
- 2026-12-21 Session 2 built (tasks 6.1, 7.1, 8.1-8.3 done; 6.2 pending). Dad confirmed `inventory_number` is in roster rows; also verified in his backend source (`ScannerRosterResource`, head 37fbec4), not yet live, so `// ASSUMED` stays. Reviewer: no blockers; fixed a silent dead end for a roster number failing the `TM-` rule (row disabled, "No tag number on file"), made the roster lookup fully case-insensitive (`COLLATE NOCASE`, table scan, fine at roster sizes), added stale-result race tests and a loading reset. Design note: the reason is chosen before a rider row can be selected. Checks: `npm run check` 81 suites / 1582 tests pass, `format:check` clean, `check:no-demo` pass, `e2e:build` ok. Maestro on iPhone 17 Pro Simulator: report-tag 10/10 (incl. 4 new Find rider flows, no selector edits), smoke 3/3, scanning 12/12 after fixing `visual-tour` (bare `hideKeyboard` replaced by the dismiss-keyboard helper). Migration 4 clears the local roster, so the first launch after the update needs connectivity to re-sync. Not run by hand: VoiceOver, large Dynamic Type, dark mode on device. Open: 6.2 live roster check (fresh activation code), then remove `// ASSUMED` on `inventory_number`.
- 2026-12-21 Task 6.2 live roster check passed on dad's dev API (`npm run test:live -- apiContract`, QR text left unset so the lookup step was skipped): activate 201, roster 200 with 4 entries, `inventory_number: string` present on 4 of 4 rows. `// ASSUMED` removed from `schemas.ts`; discovery doc and CLAUDE.md updated; the report-tag success comment in `schemas.ts` also updated (confirmed live in 5.2). `TMT_LIVE_TEST_QR_TEXT` is now optional in the live test. All sessions done.
- 2026-12-21 Dad confirmed on the dev platform after the live report of the throwaway tag: the dashboard shows the replacement task, and scanning the old QR shows the tag as revoked. Post-release checks 1 and 2 are therefore met for the report flow. No production API URL is needed while the project is in testing with no customers; internal TestFlight builds may point at the dev API.
