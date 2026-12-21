# TestFlight release checklist (internal testing)

Manual steps for Ryan. Plan: `docs/plans/testflight-release.md`. Process rationale: ADR 0003 (`docs/decisions/0003-local-xcode-archive-release.md`).

**Legend.** [V] = verified in this repo (script behaviour, plan decisions). [A] = from Apple knowledge; Apple renames and moves pages often, so re-check the label or path in the live UI and correct this file when it differs.

## Rules that always apply

- Never commit activation codes, API URLs or signing material (certificates, profiles, keys, `.p12`, App Store Connect API keys). [V]
- The production API URL comes from dad. The dev tunnel URL must not be used for a TestFlight build. [V]
- Uploads, App Store Connect changes and the enrolment payment are done by Ryan, with his explicit OK each time. [V]
- Build numbers are never reused. Record every upload in `docs/release/build-log.md`. [V]

## 1. Gate: the live API contract check

1. Get the production API base URL from dad.
2. From `mobile/`, run `npm run test:live` with `TMT_LIVE_API_BASE_URL`, `TMT_LIVE_ACTIVATION_CODE` (one-time, spent by the call) set in the shell only, plus `TMT_LIVE_TEST_QR_TEXT` (optional, but run the release gate WITH it: skipping it leaves the lookup contract unverified). [V]
3. Status: it passed against the dev tunnel on 2026-12-17 (reported by Ryan). The contract gate is met; re-run against the production URL if dad's production backend differs. If it fails, stop and fix the contract before uploading. [V]

## 2. Apple setup (once)

1. Enrol in the Apple Developer Program (about USD 99 per year) at developer.apple.com > Account > Join the Apple Developer Program, if not already enrolled. [A]
2. Note your Team ID: developer.apple.com > Account > Membership details > Team ID (10 characters). You need it as `APPLE_TEAM_ID`. [A]
3. Register the App ID: developer.apple.com > Account > Certificates, Identifiers & Profiles > Identifiers > the blue **+** > **App IDs** > Continue > type **App** > Continue. [A]
   - Description: `Trail Monitor Tags Scanner`.
   - Bundle ID: choose **Explicit** and enter `com.trailmonitortags.scanner`. [V: matches `config/buildConfig.ts`]
   - Capabilities: leave everything unticked (the app needs no special capabilities).
   - Continue > Register.
   - The bundle ID is permanent once an app uses it in App Store Connect.
   - Xcode automatic signing can also create this App ID for you on first archive; registering it first keeps the setup visible. [A]
4. Create the app record: appstoreconnect.apple.com > **Apps** > the blue **+** > **New App**. [A]
   - Platforms: iOS.
   - Name: `Trail Monitor Tags` (must be unique across the App Store; if taken, use a variant such as `Trail Monitor Tags Scanner`; the on-device name is separate).
   - Primary Language: English (South Africa) or English (U.K.), whichever Apple lists.
   - Bundle ID: pick `com.trailmonitortags.scanner` from the dropdown (it only appears once step 3 is done).
   - SKU: any internal unique string you will never change, for example `tmt-scanner-ios`. Not shown to users.
   - User Access: Full Access.
   - Create.
5. Install Xcode 26 or newer, open it once, and sign in: Xcode > Settings > **Accounts** > **+** > Apple ID. Select your team and confirm it appears. [V: plan requires Xcode 26+; A: menu names]

## 3. Build the archive

From `mobile/`, with Xcode signed in and nothing else using `mobile/ios`:

```
export APPLE_TEAM_ID=<your 10 character team id>
export IOS_BUILD_NUMBER=<next number from docs/release/build-log.md>
export EXPO_PUBLIC_API_BASE_URL=<production URL from dad>
npm run release:ios:archive
```

What the script does and does not do [V: plan task 1.2]:

- Refuses to run on a dirty git tree. Commit first; it prints the commit SHA for the build log.
- Refuses unless `APPLE_TEAM_ID`, `IOS_BUILD_NUMBER` (greater than the last build-log row) and `EXPO_PUBLIC_API_BASE_URL` are set, and `EXPO_PUBLIC_DEMO_MODE` is unset. Values are reported only as set or unset, except the build number, which is printed.
- Runs `npm run check` and the demo-exclusion check, then a production `expo prebuild --clean`, then `xcodebuild archive`, then verifies the archive: no demo code, bundle ID is `com.trailmonitortags.scanner`, no `exp+` URL scheme (not a development-client build), App Transport Security not open (`NSAllowsArbitraryLoads` is not true), and `CFBundleVersion` matches `IOS_BUILD_NUMBER`. The build number is `CFBundleVersion` in Info.plist (Expo does not write `CURRENT_PROJECT_VERSION`); the script checks it after prebuild and again in the archive.
- The first archive may prompt for keychain access (signing). Allow it, preferably "Always Allow" for the signing tool.
- Writes the archive to `mobile/build/release/TrailMonitorTags.xcarchive` (git-ignored).
- **Never uploads.**
- It shares `mobile/ios` with the dev and e2e scripts (`npm run ios`, `npm run ios:e2e`, `npm run e2e:build`). Run nothing else at the same time.

## 4. Archive privacy report

1. Open Xcode > Window > **Organizer** > **Archives** tab. Select the `TrailMonitorTags` archive (double-click `mobile/build/release/TrailMonitorTags.xcarchive` if it is not listed). [A]
2. Right-click the archive > **Generate Privacy Report** (older Xcode versions: Product > Archive menu or the archive's context menu). It produces a PDF aggregating the app's and its SDKs' privacy manifests. [A]
3. Check that required-reason API declarations exist for what the libraries use (expo-sqlite, expo-secure-store, camera, local authentication, audio). Fix anything missing, or expect Apple's validation email after upload. [V: plan step 4]
4. Check the report's data types match the privacy answers in `app-store-metadata.md` (Device ID, Name, Phone Number; app functionality; linked; no tracking). [V]

## 5. Upload

1. Organizer > **Archives** > select the archive > **Distribute App** (right-hand panel). [A]
2. Choose **App Store Connect** > Next > **Upload** > Next. [A]
3. Keep the defaults: upload symbols, manage version and build number **off** (the build number, `CFBundleVersion`, comes from `IOS_BUILD_NUMBER`), automatic signing. Next > Upload. [A]
4. Fallback if Organizer fails: export the `.ipa` with **Distribute App > App Store Connect > Export**, then upload with the Transporter app (Mac App Store, free): drag in the `.ipa` > Deliver. [A]
5. Wait for processing, about 10 to 15 minutes. You get an email when it finishes, or an email listing problems if validation failed. In App Store Connect: your app > **TestFlight** tab > **iOS** builds. [A]
6. Add a row to `docs/release/build-log.md` now (build, version, date, commit, API env label, notes, outcome). [V]

## 6. Export compliance and privacy answers (first build)

1. Every new build shows **Missing Compliance** in TestFlight until export compliance is answered. Click **Manage** next to the build (or the yellow warning) and answer the questionnaire. [A]
2. Suggested answers (draft; see `app-store-metadata.md` for the reasoning). [A: question wording changes]
   - Does the app use encryption? **Yes**.
   - Is the encryption exempt (only Apple's OS encryption, or only authentication / standard exempt uses)? The app uses standard algorithms only: HTTPS through the OS, and SQLCipher AES for local data. SQLCipher is not OS-provided, so answer honestly that it uses encryption beyond the OS and follow the follow-up questions. Do not guess an "exempt" answer: read each question.
   - Available in France? If yes, a French encryption declaration may be needed. For TestFlight you can restrict territories in the app's Pricing and Availability if needed. [A]
3. The US BIS annual self-classification report may apply (due 1 February each year). Decide with dad's team who files it. [A]
4. Record Apple's outcome in ADR 0003, then in a follow-up change set `ITSAppUsesNonExemptEncryption` accordingly (it is deliberately unset for the first build). [V]
5. App Privacy label: App Store Connect > your app > **App Privacy** > **Get Started / Edit**. Enter the answers drafted in `app-store-metadata.md`. Dad's team must confirm first. A published privacy policy URL is required before external testing or release, not for internal testing. [A]

## 7. Testers (internal)

1. Internal testers must be App Store Connect users, max 100. [A]
2. appstoreconnect.apple.com > **Users and Access** > **Users** tab > the blue **+** > enter first name, last name and email > choose a role (**Developer**, **Marketing** or **Customer Support** is enough; **App Manager** or **Admin** if they will manage builds) > restrict to this app if offered > Invite. The invitee accepts by email and signs in with their Apple ID. [A]
3. App Store Connect > **Apps** > your app > **TestFlight** > left sidebar **Internal Testing** > **+** next to "Internal Testing" > name the group (for example `Core team`) > tick **Enable automatic distribution** only if you want every new build pushed > Create. [A]
4. Open the group > **Testers** > **+** > tick the users > Add. [A]
5. In the group > **Builds** > **+** > select the build > Add. Internal builds need no Beta App Review. [A]
6. Each tester installs the TestFlight app from the App Store on a physical iPhone, signs in with the invited Apple ID, accepts the invitation and taps **Install**. [A]

## 8. Device smoke test (physical iPhone, TestFlight build)

Use the TestFlight build, not a dev build. Real camera, Face ID and Keychain have never run on a physical iPhone, so this is that test. [V: plan step 8]

- Activate with a real one-time code (supplied from your shell or password manager, never committed or pasted into docs).
- Face ID unlock.
- Camera scan of a real tag: online and offline (airplane mode) paths.
- Emergency contact call (ICE).
- Deactivate (wipe), and relaunch after reinstall.
- Confirm the device appears in the platform as a generic model name (for example "iPhone 16"), not a personal name.
- Confirm TestFlight shows the expected version and build number (`CFBundleVersion`).

## 9. Record

- Add or update the build-log row (outcome, issues). [V]
- Check `git diff` for secrets, URLs and codes before any commit. [V]

## 10. Before external testers (later)

- Privacy policy and support URL live on dad's platform site (draft: `privacy-policy-draft.md`).
- Reviewer activation code arranged with dad (see reviewer notes in `app-store-metadata.md`).
- TestFlight **Test Information** filled in: Beta App Description, feedback email, contact details, review notes, sign-in info. [A: App Store Connect > your app > TestFlight > Test Information]
- First build for an external group goes through Beta App Review. [A]
- Plan a re-upload cadence: builds expire 90 days after upload. [A]

## Notes

- Internal testers must be App Store Connect users (max 100). External testing is a separate path (public link or email invites, Beta App Review). [A]
- Builds expire 90 days after upload. Upload a fresh build with a higher number before then. [A]
- Rollback: stop testing a bad build in App Store Connect (TestFlight > build > Expire Build), point testers to the previous one, upload a fix with a higher build number. [V/A]
- Stuck tester device: deactivate or reinstall (reinstall clears stale Keychain items per ADR 0001); revoke or reissue the activation code with dad's platform. [V]
- Updating over an installed build that predates report-tag Find rider (database migration 4) clears the local roster; the first launch after the update needs connectivity to re-sync before offline scans validate. Tell testers.
