# Home scan flow
Status: done
Branch: feature/home-scan-flow (branch from `feature/api-scan-results-alignment`, which this plan builds on; Ryan pushes and merges)

## Goal

Replace "open straight onto the camera" with dad's flow: open app → **Home** → **Scan** button → camera → result → **Next Scan** or **Home**; if neither is tapped in time the app returns to Home on its own. Add a hint on the camera screen when nothing decodes (damaged tag).

Source: `docs/feedback/2026-12-18-dad-api-and-flow-feedback.md` item 4 and the damaged-QR gap in item 2. Item 3 (admin platform cannot mark tags damaged) is dad's side.

## Scope

### In

- Tabs become **Home, History, Settings**. The app lands on Home.
- Home: brand header (cluster name + ConnectivityPill, unchanged), one large primary **Scan** button, today's scan count card (moved from the camera screen).
- Camera screen becomes a full-screen route `app/scan.tsx` (no tab bar) with a **Home** button where the count card was.
- Result panel buttons: Emergency details (as today), **Next Scan** (primary, was "Scan next"), **Home** (secondary).
- Auto-return to Home from a result: Valid after 10 s, every other status after 30 s. Visible countdown bar and text "Returning to Home in Ns". Paused while the user touches the panel and while Emergency details is open; restarts from full when it may run again (today's behaviour). With a screen reader on: no auto-return, no countdown, the panel waits for a tap.
- Camera idle: after 60 s on the camera screen with no accepted scan and no touch, return to Home.
- Damaged-QR hint: after 8 s with no decoded code, show in the status box "Can't read the tag? It may be damaged. Ask the club." It clears on the next decode and the 8 s timer restarts after a result and after Next Scan.
- Tests, Maestro flows, DESIGN.md and docs updated.

### Out

- Last-scan card on Home, manual "tag damaged" button, any scan-history change (no migration).
- Backend changes; marking tags damaged (dad's platform).
- A new TestFlight build (a later `/release`).
- Multi-club / cluster behaviour (parked V1.1).

## Decisions

- **Home replaces the Scan tab** (Ryan, 2026-12-18). Camera is a root-Stack route `scan`, a sibling of `(tabs)` and `emergency/[historyId]`, added to the `tabs` list in `src/app-shell/rootRouteScreens.ts` so the existing `Stack.Protected` gate covers it. Swipe-back disabled on `scan`. Locking while on `/scan` unmounts the camera and result (the gate removes the route); after unlock the app lands on Home. Asserted in `rootGate.test`, then confirmed in the Simulator.
- **Valid no longer flips back to the camera by itself.** All statuses: result, then Next Scan / Home / timeout to Home (Ryan, 2026-12-18). Timeouts 10 s Valid, 30 s others, paused during Emergency details (Ryan).
- **Camera idle return after 60 s; hint after 8 s** (Ryan). "No decode" = no `onBarcodeScanned` callback fired. A decoded non-TMT code is an Invalid QR result, not a "no decode". The camera cannot tell "no QR in view" from "damaged QR", so the wording stays soft.
- **Idle definition for the 60 s return:** reset by an accepted scan, a result closing, or a touch on the camera screen (torch, Home). It is its own timer, separate from the app lock's activity tracker.
- **Existing test IDs are kept** so most flows survive: `today-scan-count` (now on Home), `scanner-content` (camera screen), `scan-result-scan-next` (Next Scan), `scan-result-auto-reset`. New IDs: `home-scan-button`, `scan-result-home`, `scanner-home-button`, `scan-hint`.
- **`debug/scan` demo deep link (option B, simplest):** it only reaches a mounted scanner. When a scan is emitted the redirect returns `null` (stay on the camera) instead of `/`, which would navigate away; it returns `/` only when rejected. Maestro's `scan-payload` subflow first opens the camera from Home (tap `home-scan-button`) when `scanner-content` is not visible. No queue in the demo bus.
- **Duplicate filter** stays per camera-screen lifetime: Next Scan keeps the 10 s window; leaving to Home and tapping Scan starts a fresh filter, so the same tag scanned again after returning to Home is accepted (intended: going Home and back is a new intent).
- **Timers run only while the camera is live** (`isCameraLive`, i.e. focused, camera available, permission granted) **and the flow phase is `ready`**. They stop while verifying, while a result shows, while Emergency details covers `/scan`, and in the permission / no-camera / Simulator states, so the hint never shows over a permission prompt. The 60 s idle return is disabled with a screen reader on (like the result auto-return); `useIsScreenReaderEnabled` is extracted from `ScanResultPanel` to a shared hook.
- **Home's count refreshes on focus** (Home stays mounted under `/scan`).
- **Per-phase checks:** phases 1-3 only compile and pass together (1.1 removes exports the panel imports; 1.3 changes the root route). Run `npm run check` at the end of phase 3, not between phases; each task still runs its own test file.
- **Panel contract:** `ScanResultPanel` props `onScanNext` (Next Scan) and new `onReturnHome` (Home button and timeout). `ScannerScreen` wires `onReturnHome` to `router.dismissTo('/')` (pops `scan`; `replace('/')` would leave two Home entries). The 60 s idle return uses the same call. Home's Scan button uses `router.navigate('/scan')` so a double tap cannot stack two cameras (tested).
- **Copy:** "Next Scan" (capital S, per dad) replaces "Scan next" everywhere, incl. the VoiceOver prompt: "Tap Next Scan to continue, or Home to leave."
- **No new dependencies.** No ADR needed (navigation shape is recorded here and in DESIGN.md).

## Tasks

### Phase 1 — Specs, constants, Home, tabs (parallel; disjoint files)
- [x] 1.1 Result timing and copy (keep `buildResultAnnouncement` in step): replace `VALID_AUTO_RESET_SECONDS` with `getAutoReturnSeconds(status)` (10 / 30), countdown text "Returning to Home in Ns", Next Scan wording and the screen-reader prompt/announcement; update tests — agent: implementer · files: `mobile/src/features/scan-result/scanResultCopy.ts`, `mobile/__tests__/features/scan-result/scanResultCopy.test.ts`
- [x] 1.2 Camera timers hook `useCameraIdleTimers({ isActive, onIdleTimeout })` returning `{ isHintVisible, notifyDecoded, notifyActivity, restart }` (8 s hint, 60 s idle, `isActive` input pausing and resetting both, idle disabled with a screen reader on, fake-timer tests incl. inactive states, constants exported; hook doc: only decodes while the phase is `ready` are seen, and duplicate-filtered repeats count as decodes) plus the shared `useIsScreenReaderEnabled` hook extracted from `ScanResultPanel` — agent: implementer · files: `mobile/src/features/scanner/useCameraIdleTimers.ts`, `mobile/src/accessibility/useIsScreenReaderEnabled.ts`, `mobile/__tests__/features/scanner/useCameraIdleTimers.test.ts`, `mobile/__tests__/accessibility/useIsScreenReaderEnabled.test.ts`
- [x] 1.3 Home screen: header + ConnectivityPill (sync as on the old scan screen), large primary `Button` "Scan" (`home-scan-button`, leading icon `scan-outline`) navigating to `/scan` (`router.navigate`, double-tap guarded), count card with `today-scan-count` (reuse `useTodayScanCount`, same labels, refreshed every time Home regains focus), VoiceOver title "Home"; route file renders it. Tests: double tap opens one camera, count refreshes on focus — agent: implementer · files: `mobile/src/features/home/HomeScreen.tsx`, `mobile/app/(tabs)/index.tsx`, `mobile/src/features/scanner/useTodayScanCount.ts`, `mobile/__tests__/features/home/HomeScreen.test.tsx`
- [x] 1.4 Tab bar: Home (icon `home-outline`/`home`), History, Settings; add the icons to the icon set — agent: implementer · files: `mobile/app/(tabs)/_layout.tsx`, `mobile/src/components/Icon.tsx`
- [x] 1.5 DESIGN.md: tabs (Home, History, Settings), new Home section, camera screen (Home button replaces count card, hint, 60 s idle), result panel (Next Scan + Home, timeouts, countdown text, VoiceOver rule), motion section, removed-for-V1 line "Scan next" → "Next Scan"; update the feedback doc status lines — agent: general · files: `DESIGN.md`, `docs/feedback/2026-12-18-dad-api-and-flow-feedback.md`

### Phase 2 — Result panel and demo deep link (parallel; after phase 1)
- [x] 2.1 `ScanResultPanel`: Home secondary button (`scan-result-home`), "Next Scan" label, auto-return for every status using `getAutoReturnSeconds`, call `onReturnHome` at 0, no countdown with a screen reader on (import the shared `useIsScreenReaderEnabled`); `onReturnHome` is `router.dismissTo('/')` at the call site; keep pause on touch and while Emergency is open; update header comments and tests (incl. the navigation test: Stack with `scan` + Tabs, pause while Emergency open, resume fresh on Back) — agent: implementer · files: `mobile/src/features/scan-result/ScanResultPanel.tsx`, `mobile/__tests__/features/scan-result/ScanResultPanel.test.tsx`, `mobile/__tests__/features/scan-result/ScanResultPanel.navigation.test.tsx`
- [x] 2.2 Demo `debug/scan` link returns `null` after an emitted scan (stay on camera), `/` only when rejected; log `scanner_not_mounted` when on Home; check Emergency Back from `[(tabs), scan, emergency]` still returns to the panel (and its `/` fallback lands on Home); refresh stale "Scan tab" comments — agent: implementer · files: `mobile/src/features/scanner/demoDebugScanDeepLink.ts`, `mobile/src/features/scanner/simulateScanBus.ts`, `mobile/app/+native-intent.tsx`, `mobile/app/(onboarding)/roster-ready.tsx`, `mobile/src/features/scan-result/EmergencyContactScreen.tsx` (only if needed), `mobile/__tests__/features/scanner/nativeIntent.test.ts`, `mobile/__tests__/features/scan-result/EmergencyContactScreen.test.tsx`, `mobile/__tests__/features/onboarding/rosterReadyScreen.test.tsx`

### Phase 3 — Camera route (after phase 2)
- [x] 3.1 `ScannerScreen` and route: new `app/scan.tsx` (`useIsFocused` → `isScreenFocused`, `animation: none`, `gestureEnabled: false`), register `scan` in `rootRouteScreens.ts`; remove the count card, add Home button (`scanner-home-button`, secondary `Button`, `home-outline`); wire `useCameraIdleTimers` (decode on every `onBarcodeScanned`, activity on touch/torch, restart on result close / Next Scan, idle → `router.dismissTo('/')`), show the hint in the status box style (`scan-hint`, `headerBackground` + `onHeader`, announced once to VoiceOver), pass `onReturnHome` (`router.dismissTo('/')`); timers gated as in Decisions (`isActive` = camera live and phase `ready`); update `useScanFlow` comment; update tests (`ScannerScreen`, `rootGate`, `rootRouteScreens`) — agent: implementer · files: `mobile/app/scan.tsx`, `mobile/src/features/scanner/ScannerScreen.tsx`, `mobile/src/features/scanner/useScanFlow.ts`, `mobile/src/app-shell/rootRouteScreens.ts`, `mobile/__tests__/features/scanner/ScannerScreen.test.tsx`, `mobile/__tests__/app/rootGate.test.tsx`, `mobile/__tests__/app/rootRouteScreens.test.ts`. Extra tests: stack depth after Home and after the timeout, hint not shown without camera/permission, no idle return with a screen reader, lock on `/scan` then unlock lands on Home, a `/scan` link while locked or not activated is blocked

### Phase 4 — Maestro flows and docs (parallel; after phase 3)
**Subflow contract (4.1 and 4.2 agree on this):** `scan-payload` (opens the camera from Home if `scanner-content` is not visible, feeds `debug/scan`, waits for `scan-result-panel`), `dismiss-result` (taps `scan-result-scan-next`, waits for `scanner-content`), `go-home` (taps `scan-result-home` or `scanner-home-button`, waits for `home-scan-button`). 4.2 owns the files; 4.1 only calls them. Flows must not wait out the 30 s timeout: assert the countdown text, then tap.

- [x] 4.1 Shared and onboarding-security flows: `activate-demo-device` waits for Home (`today-scan-count`); `lock-and-unlock`, `deep-link-while-locked`, `passcode-required`, `activate-*`, `record-one-valid-scan` (via the subflow contract below; tap Home, assert count 1, never rely on the 10 s timeout), `assert-locked-without-personal-data`, `smoke/*`; update their READMEs — agent: implementer · files: `mobile/.maestro/_shared/**`, `mobile/.maestro/onboarding-security/**`, `mobile/.maestro/smoke/**`
- [x] 4.2 Scanning flows: `scanning/subflows/*` (`scan-payload` opens camera first; `dismiss-result` taps Next Scan; new `go-home`), `valid-auto-reset` (rewrite: 10 s → Home), `status-panels` (countdown on every status), `duplicate-scan`, `history-to-ice` (timings), `offline-fallback`, `expired-roster` (no Scan tab), `settings-toggles`, `visual-tour`; new flow `scanning/home-flow.yaml` (Home → Scan → result → Next Scan → Home) and `scanning/damaged-hint.yaml` (no decode 8 s → hint) ; README — agent: implementer · files: `mobile/.maestro/scanning/**`
- [x] 4.3 Docs: CLAUDE.md folder map/rules if stale (landing screen), `docs/release/testflight-checklist.md` first-run steps if they mention the camera landing, `mobile/scripts/e2e/README.md` if stale — agent: general · files: `CLAUDE.md`, `docs/release/testflight-checklist.md`, `mobile/scripts/e2e/README.md`

### Phase 5 — Verify (after phase 4)
- [x] 5.1 `/quality-check` (`npm run check`, `format:check`), `npm run e2e:build`, run all Maestro flows in the Simulator, capture Home / camera hint / result screenshots in light and dark; fix findings; check lock-while-on-`/scan` returns to Home — agent: implementer · files: any file above (sole owner in this phase)
- [x] 5.2 Update ROADMAP row to done after Ryan's review; add Log entries — agent: general · files: `docs/ROADMAP.md`, `docs/plans/home-scan-flow.md`

## Sessions

- [x] Session 1 — Code: phases 1-3 · after: none · run: `/build-feature home-scan-flow --session 1`
- [x] Session 2 — E2E, docs, verify: phases 4-5 · after: 1 · run: `/build-feature home-scan-flow --session 2`

## Test plan

- Tools: `npm run check` (typecheck, lint, Jest), `npm run format:check`, Maestro e2e on the Simulator (`e2e:build`, `e2e:test`), `scripts/check-no-demo-in-prod.sh` unchanged and still passing.
- Unit/component: timing constants and per-status timeouts; timer hook with fake timers (hint at 8 s, idle at 60 s, resets on decode/touch, stops during lookup/result); result panel (Home and Next Scan buttons, auto-return every status, pause on touch and while Emergency open, screen reader: no timer); Home screen; tab layout via the root gate; route map.
- E2E (critical flow, no data writes changed): Home → Scan → Valid → timeout to Home; Expired → Next Scan → camera; Home button; hint; History → Emergency return; lock/unlock lands on Home; revoked wipe still works.
- Run the app in the Simulator and confirm the flow by eye, light and dark, Dynamic Type large (Home, Scan button). Real camera and torch are not available in the Simulator: Ryan checks the hint and idle return on a real device (TestFlight build, a later `/release`).
- No tooling skipped. No data, storage or API changes, so no Release safety section.

## Log

- 2026-12-19 Phase 1 done (1.1-1.5). Own test files pass (scanResultCopy 16, idle timers + screen-reader hook 10, Home 4). Global check deferred to end of phase 3 per Decisions. Notes: Home count refresh lives in HomeScreen (`useFocusEffect`), not the hook; Scan button is the standard full-width primary (Button has no size prop); camera Home button placed top-left in DESIGN.md.

- 2026-12-19 Phase 2 done (2.1, 2.2). Panel tests 59 pass; nativeIntent/Emergency/rosterReady 110 pass. Open note: buildResultAnnouncement appends the screen-reader prompt only for Valid while the on-screen prompt shows for all statuses (to review in 3.1/review).

- 2026-12-19 Phase 3 done (3.1). Reviewer found 1 blocker (notifyActivity started the 60 s idle timer while inactive, could eject the user from Emergency details) plus should-fixes; all fixed with regression tests (screen-reader prompt now on every announcement, unused `restart` removed, hint timer no longer reset by screen-reader flag, log key renamed). `npm run check`: typecheck + lint + 76 suites / 1393 tests pass; `format:check` pass. Not yet run (session 2): Maestro flows, Simulator run, demo-sentinel script; real-camera hint/idle checks need a device. Session 1 complete; plan stays in-progress for session 2.

- 2026-12-19 Phase 4 done (4.1-4.3). Maestro flows rewritten for Home-first flow; new `go-home` subflow, `home-flow`, `damaged-hint` (Simulator has no camera, so it asserts "No camera available" and no hint; real hint and 60 s idle are device-only, documented in the scanning README). Docs (CLAUDE.md, testflight checklist, e2e README) had nothing stale. YAML parses and Prettier clean; flows not yet run (phase 5). Watch in phase 5: `go-home` race, `N scans today` label matching.

- 2026-12-19 Phase 5 done (5.1, 5.2). `npm run check` 76 suites / 1393 tests pass, `format:check` pass, `check-no-demo-in-prod.sh` all PASS, `e2e:build` OK. Maestro on iPhone 17 Pro Simulator: smoke 3/3, onboarding-security 7/7, scanning all flows green (first full run 7/10; the 3 failures were flow bugs, fixed: hideKeyboard removed, scroll before taps under the tab bar; each re-run singly, folder not re-run whole). Simulator has a virtual camera, so `damaged-hint` (rewritten) and new `idle-return` (60 s) and `lock-on-scan` (lock on /scan, unlock lands on Home) run there. Screenshots (light/dark Home, camera, results) reviewed in scratchpad, not committed. No app code changed in phase 5. Device-only: real QR decode, torch, hint with a real tag. Open, not in scope: lock screen at accessibility-extra-large text (title huge, subtitle under Unlock button; unknown if pre-existing) and Settings rows under the tab bar at large text; visual-tour at that size failed at activation. Session 2 complete; plan done.
