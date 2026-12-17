# TestFlight Release (internal testing)
Status: done
Branch: feature/testflight-release (branch from the current work; Ryan pushes and merges)

## Goal

Get the scanner app onto Ryan's iPhone and any internal testers through TestFlight, from a repeatable local build, with the release paperwork (privacy, export compliance, listing text) ready for external testing later.

## Scope

### In

- Production build config: fail-fast env checks, `ios.buildNumber`, `ios.appleTeamId`, privacy manifest entry.
- A local release script: prebuild (production), `npm run check`, demo-exclusion check, Xcode archive, and a check that the archive's JS bundle has no demo code. It never uploads.
- Stop sending the device's user-given name to the backend (send the generic model name), so no personal name leaves the phone.
- Release docs in `docs/release/`: a step-by-step checklist (Apple setup, archive, upload, internal tester setup), build log, App Store metadata draft (incl. privacy label answers, export-compliance answer, review notes), privacy policy draft for dad to publish.
- Doc updates: root `CLAUDE.md` commands, both READMEs, ROADMAP, stale "placeholder until TestFlight" comments.
- ADR 0003: local Xcode archive release process.

### Out

- Public App Store submission, screenshots, age rating.
- External testers / Beta App Review (planned for after the live API check; the docs prepare for it).
- EAS, fastlane, CI. Android. Hosting the privacy policy (dad's platform site).
- Any backend change. No new dependencies.

## Decisions

- **Apple account:** Ryan's own Developer account (transferable later; bundle ID unchanged).
- **Bundle ID:** `com.trailmonitortags.scanner` (already in `config/buildConfig.ts`). Permanent once created in App Store Connect.
- **Build method:** local Xcode archive, upload via Xcode Organizer (Transporter as fallback). Automatic signing; team from `APPLE_TEAM_ID` env so `prebuild --clean` keeps it.
- **Version/build numbers:** `version` stays `1.0.0` until a user-visible change. Build number is a monotonic integer from env `IOS_BUILD_NUMBER`, required for production, recorded in `docs/release/build-log.md`.
- **Testers:** internal only first (App Store Connect users, no Beta App Review). External after the live API check passes.
- **API URL:** supplied by dad, passed as `EXPO_PUBLIC_API_BASE_URL` in the shell at archive time, never committed. First upload is gated on a passing `npm run test:live` (task 6.1 of the V1 plan).
- **device_name:** send `Device.modelName` (e.g. "iPhone 16") instead of `Device.deviceName`, which can be "Ryan's iPhone" (PII). The backend field stays a plain string, so the contract is unchanged (task 1.5).
- **Privacy manifest vs label:** the manifest declares DeviceID, Name and PhoneNumber (rider and emergency-contact data held on the device, app functionality, linked, no tracking); the App Store Connect label (entered manually) says the same. Dad's team confirms.
- **Privacy:** privacy policy and support URL hosted on dad's platform site (needed for external testing, not internal). Label answers drafted by us, confirmed by dad's team.
- **Export compliance:** leave `ITSAppUsesNonExemptEncryption` unset for the first build and answer the App Store Connect questionnaire honestly (encryption: yes, standard algorithms: HTTPS + SQLCipher AES). Every build waits on "Missing Compliance" until answered in App Store Connect (acceptable for the first builds). Record Apple's outcome in ADR 0003 and set the key afterwards. SQLCipher is non-OS AES, so a US BIS annual self-classification report (due 1 Feb) and, if France is a territory, a French declaration may apply: restrict territories for TestFlight if needed.
- **Scope of store paperwork:** TestFlight now, listing text drafted only.
- ADR: [0003](../decisions/0003-local-xcode-archive-release.md) (written in task 1.4).

## Tasks

### Phase 1: Build config, script, docs (parallel; no shared files)

- [x] 1.1 Release config. In `buildConfig.ts` add pure helpers: `parseIosBuildNumber` (positive integer string), `requireProductionReleaseEnv` (production only: throws if `APPLE_TEAM_ID`, `IOS_BUILD_NUMBER` or `EXPO_PUBLIC_API_BASE_URL` is missing/blank; other variants unaffected). In `app.config.ts` set `ios.buildNumber`, `ios.appleTeamId`, and `ios.privacyManifests.NSPrivacyCollectedDataTypes` declaring DeviceID (scanner UUID, app functionality, linked, no tracking). Update the "placeholder until TestFlight" comment. Unit tests for every helper incl. error messages. `parseIosBuildNumber` rejects leading zeros, non-digits and over-long values. Privacy manifest: DeviceID, Name, PhoneNumber as in Decisions. Do not set `ITSAppUsesNonExemptEncryption`. Add dummy `APPLE_TEAM_ID=TESTTEAM00` and `IOS_BUILD_NUMBER=1` to `run_expo_for_production` in `scripts/check-no-demo-in-prod.sh`, because `app.config.ts` is evaluated by every expo command and production would otherwise throw. Add a Jest test that imports the default export of `app.config.ts` per variant and asserts bundle ID, `ios.buildNumber`, `appleTeamId`, `privacyManifests`, and that development/e2e need neither env var. — agent: implementer · files: `mobile/config/buildConfig.ts`, `mobile/app.config.ts`, `mobile/__tests__/config/buildConfig.test.ts`, `mobile/__tests__/config/appConfig.test.ts`, `mobile/scripts/check-no-demo-in-prod.sh`
- [x] 1.2 Release script and npm scripts. The archive check needs the demo sentinel list. `check-no-demo-in-prod.sh` (owned by 1.1) keeps its own copy; the new `scripts/bundle-check/demo-sentinels.sh` holds a second copy for the archive check. This one duplication is accepted and noted in the ADR; extract a shared file at the next change.
  - `scripts/release/build-testflight-archive.sh`: warns it shares `ios/` with the e2e/dev scripts (never run concurrently); refuses to run with a dirty git tree (prints the commit SHA for the build log); refuses unless `APPLE_TEAM_ID`, `IOS_BUILD_NUMBER` (and greater than the last build-log row), `EXPO_PUBLIC_API_BASE_URL` are set and `EXPO_PUBLIC_DEMO_MODE` is unset; exports `EXPO_NO_DOTENV=1` so a local `.env` cannot change the build; runs `npm run check` and `npm run check:no-demo`; `APP_VARIANT=production npx expo prebuild --platform ios --clean`; verifies the generated project (`PRODUCT_BUNDLE_IDENTIFIER = com.trailmonitortags.scanner`, `CURRENT_PROJECT_VERSION` = build number, team set); `xcodebuild archive -workspace ... -scheme ... -configuration Release -destination 'generic/platform=iOS' -archivePath build/release/TrailMonitorTags.xcarchive -allowProvisioningUpdates CODE_SIGN_STYLE=Automatic`; then calls the archive check. Prints the next step (privacy report, then Organizer upload) and never uploads. Env values are reported only as set/unset.
  - `scripts/release/check-archive-has-no-demo.sh`: reads `<archive>/Products/Applications/TrailMonitorTags.app/main.jsbundle` directly (no unzip); asserts the positive control `/api/v1/tags/lookup` is present (so the grep cannot pass vacuously) and every demo sentinel is absent; asserts Info.plist has the production bundle ID, no `exp+` scheme, `NSAllowsArbitraryLoads` false; prints bundle ID, version, build number.
  - `package.json`: add `release:ios:archive`. `mobile/.gitignore`: ignore `/build/`.
  — agent: implementer · files: `mobile/scripts/release/build-testflight-archive.sh`, `mobile/scripts/release/check-archive-has-no-demo.sh`, `mobile/scripts/bundle-check/demo-sentinels.sh`, `mobile/package.json`, `mobile/.gitignore`
- [x] 1.3 Release docs. Create `docs/release/testflight-checklist.md` (see Release checklist below, expanded with exact click paths), `docs/release/build-log.md` (table: build number, version, date, git commit, API env, notes, outcome), `docs/release/app-store-metadata.md` (name, subtitle, description, keywords, category, support/privacy URL placeholders; App Privacy label answers from the data-flow facts below; export-compliance answers; TestFlight Beta App Description and "What to test"; reviewer notes incl. the activation-code plan; screenshot plan), `docs/release/privacy-policy-draft.md` (plain-language draft for dad to publish). No activation codes or real URLs. — agent: general · files: `docs/release/testflight-checklist.md`, `docs/release/build-log.md`, `docs/release/app-store-metadata.md`, `docs/release/privacy-policy-draft.md`
- [x] 1.5 Generic device name. In `getDeviceName` send `Device.modelName` (trimmed, existing fallback when empty) instead of `Device.deviceName`; update the existing deviceSession test and add a case proving the user-given name is never used. — agent: implementer · files: `mobile/src/session/deviceSession.ts`, `mobile/__tests__/session/session/deviceSession.test.ts`
- [x] 1.4 ADR 0003: local Xcode archive over EAS/fastlane (why, trade-offs, when to revisit), build-number scheme, env-driven signing team, sentinel-list duplication, export-compliance outcome placeholder. Short. — agent: general · files: `docs/decisions/0003-local-xcode-archive-release.md`

### Phase 2: Doc sync and verification

- [x] 2.1 Update docs to match: root `CLAUDE.md` (Commands: release script; Pointers: release docs, ADR 0003; remove stale placeholder note), `README.md:45`, `mobile/README.md` (:28, :48, :160), `docs/ROADMAP.md` link. Keep edits minimal. — agent: general · files: `CLAUDE.md`, `README.md`, `mobile/README.md`, `docs/ROADMAP.md`
- [x] 2.2 Consistency review (read-only): privacy manifest vs privacy-label answers vs policy draft vs real data flow in `src/api`; checklist steps match the script's behavior; no secrets/URLs committed. Report blockers. — agent: researcher · files: none (read-only)

## Sessions

- [x] Session 1: Build config, script, docs: phases 1-2 · after: none · run: `/build-feature testflight-release`

(One session: phase 1 tasks are disjoint, and the plan is small.)

## Test plan

- `npm run check` (typecheck, lint, Jest) in `mobile/`; new unit tests cover the release helpers (valid/invalid build numbers, missing env per variable, production-only enforcement, other variants unaffected).
- `npm run check:no-demo` still passes.
- Run the app: the release script's own post-prebuild and post-archive checks confirm the bundle ID, `CFBundleVersion` = `IOS_BUILD_NUMBER`, no demo code, positive control present; `build-testflight-archive.sh` is exercised through the archive step on Ryan's Mac (signing needs his Apple account). The script's failure paths (missing env, demo flag set) are tested by running it with each broken.
- Existing Maestro e2e flows (e2e variant) re-run to confirm the config change did not break the demo build.
- **Not testable by us:** real upload, signing and TestFlight install need Ryan's Apple account; those are the manual checklist steps below, with results logged in `docs/release/build-log.md`. Real camera, Face ID and Keychain have never run on a physical iPhone; the first TestFlight install is that test.
- No missing tooling: no new test tools needed.

## Release checklist (manual, Ryan; detail in `docs/release/testflight-checklist.md`)

1. **Gate:** dad provides the API base URL; `npm run test:live` passes (V1 plan task 6.1). If it fails, stop and fix the contract before uploading.
2. **Apple setup (once):** enrol in the Developer Program (USD 99/yr) if not yet; note the Team ID; register App ID `com.trailmonitortags.scanner` (explicit; no special capabilities); create the app in App Store Connect (name, primary language, SKU; the name must be unique); Xcode 26+ installed and signed in.
3. **Build:** Xcode must be signed in to your Apple ID (the first archive may prompt for keychain access). From `mobile/`, export `APPLE_TEAM_ID`, `IOS_BUILD_NUMBER` (next number from the build log), `EXPO_PUBLIC_API_BASE_URL`; run `npm run release:ios:archive`.
4. **Archive privacy report:** Xcode "Generate Privacy Report"; fix any missing required-reason API declarations for expo-sqlite, secure-store, camera, local-authentication, audio, or Apple's validation email.
5. **Upload:** Xcode Organizer: Distribute App, App Store Connect, Upload (Transporter as fallback). Wait for processing (about 10-15 min) and the email.
6. **Compliance (first build):** every build shows "Missing Compliance" until answered; answer the export-compliance questionnaire; fill App Privacy label for App Store Connect (draft in `app-store-metadata.md`; dad's team confirms); then set `ITSAppUsesNonExemptEncryption` per Apple's outcome in a follow-up change.
7. **Testers:** add testers in Users and Access (they must be App Store Connect users), create an internal group, add the build, install through the TestFlight app on a physical iPhone.
8. **Device smoke test (physical iPhone):** activation with a real one-time code (from the shell/env, never committed), Face ID unlock, camera scan of a real tag, online and offline (airplane mode) paths, ICE call, deactivate/wipe, relaunch after reinstall. Confirm the device shows in the platform as a generic model name, not a personal name.
9. **Record:** build log row, any issues.
10. **Before external testers:** privacy policy and support URL live on dad's site; reviewer activation code arranged with dad; Beta App Description, feedback email and review notes entered; builds expire after 90 days, so plan a re-upload cadence.

## Release safety

- **Backup:** nothing on the backend or in app data changes. Config changes are in git; the build log records every uploaded build's commit.
- **Rollback plan:** TestFlight builds are not forced on testers. Stop testing a bad build in App Store Connect, point testers to the previous build, and upload a fixed build with a higher build number (numbers are never reused). Revert the config commit if the config was at fault.
- **Recovery steps:** a tester device that cannot activate or is stuck: deactivate or reinstall (reinstall clears stale Keychain items per ADR 0001); revoke or reissue the activation code with dad's platform.
- **Post-release verification:** the device smoke test (checklist step 8) on the TestFlight build, not a dev build; confirm the build shows the right version/build number in TestFlight; confirm no secrets or URLs in the diff (`git diff` review before commit).
- **Never:** commit activation codes, API URLs, or signing material. High-impact actions (enrolment payment, App Store Connect changes, uploads) are done by Ryan or with his explicit OK each time.

## Data-flow facts (for the privacy label and policy)

- Sent to backend: activation code, `device_name` + platform (activate); raw QR text (online lookup); bearer token. Received: scanner UUID, token, club name, rider name, club, status, emergency contact (roster is hashed IDs plus rider fields).
- Never sent: GPS, scan history, rider data from the device. Scan history stays on device. No analytics, ads or tracking SDKs.
- Whether this is "collected" under Apple's definition (backend belongs to the platform owner) is for dad's team to confirm; the draft errs on the side of declaring device ID and rider contact data handled for app functionality, no tracking.

## Log

- 2026-12-17: Ryan reported the live API check (V1 task 6.1, `npm run test:live`) passed against dad's dev tunnel. Not re-run by Claude. Checklist gate 1 is met for the contract; the production URL from dad is still needed. Build session: update V1 plan task 6.1, CLAUDE.md ("live check pending") and `// ASSUMED` markers to match.
- 2026-12-17: Session 1 built. Phase 1 (1.1-1.5) done; reviewer found one blocker (script checked CURRENT_PROJECT_VERSION, which Expo never writes; now checks Info.plist CFBundleVersion in prebuild output and in the archive) plus should-fixes, all fixed. Phase 2: docs synced; consistency review found no secrets and no blockers; doc wording fixed (retention, scanner UUID not sent after activation, roster download listed). Checks: typecheck, lint, 72 suites / 1237 tests, format:check, check:no-demo all pass. NOT run (needs Ryan's Apple signing): prebuild --clean production, xcodebuild archive, upload; the Info.plist build-number check and DEVELOPMENT_TEAM grep are unverified until the first real archive. Maestro e2e not re-run (e2e variant unchanged apart from config; no native change). Open for dad's team: confirm privacy label rows and export-compliance outcome. Note: code purges the roster on expiry but does not wipe (CLAUDE.md lists expiry as a wipe): wording in CLAUDE.md storage rule worth checking separately.
- 2026-12-17 (manual release steps, Ryan): Team ID found, App ID registered, App Store Connect app record created. `npm run release:ios:archive` ran for real (build 1, dev API URL, automatic signing): ARCHIVE SUCCEEDED and the archive check passed, so the Info.plist build-number and DEVELOPMENT_TEAM checks are confirmed. Uploaded via Xcode Organizer as TestFlight Internal Only; dSYM warnings for prebuilt frameworks only. Export compliance answered (standard algorithms), no follow-up questions. Group Core testers with two internal testers; build 1 installed on dad's iPhone and being installed on Ryan's. First test on a physical iPhone has started; findings pending. Checklist notes: the build had to be added to the group from the build page (the group page showed no + button), and the dev API URL was used for these testing builds, not a production one.
