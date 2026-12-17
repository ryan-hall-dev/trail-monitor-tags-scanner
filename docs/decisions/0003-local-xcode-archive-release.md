# 0003: Local Xcode archive for TestFlight releases
Date: 2026-12-17 · Status: accepted

**Context:**
- The app must reach Ryan's iPhone and internal testers through TestFlight.
- A tiny team (one releaser), a single iOS app, and `ios/` is already generated locally by `expo prebuild`.
- Plan: `docs/plans/testflight-release.md`.

**Decision:**
- Build with a local Xcode archive (`npm run release:ios:archive`), then upload through Xcode Organizer (Transporter as fallback). The script never uploads.
- Automatic signing with Ryan's own Apple Developer account. The bundle ID `com.trailmonitortags.scanner` is unchanged if the account is transferred later.
- Signing team comes from env `APPLE_TEAM_ID` (read in `app.config.ts`), so `prebuild --clean` keeps it and the account can change without code edits.
- Version stays `1.0.0` until a user-visible change. Build number is a monotonic integer from env `IOS_BUILD_NUMBER`, required for production, never reused, and recorded in `docs/release/build-log.md` (with commit SHA).
- The API URL is passed only as `EXPO_PUBLIC_API_BASE_URL` in the shell at archive time, never committed. `EXPO_NO_DOTENV=1` makes the build hermetic: a local `.env` cannot change it.
- Before the archive: `npm run check` and `npm run check:no-demo`. After it: `check-archive-has-no-demo.sh` reads `main.jsbundle` from the archive, asserts a positive control (`/api/v1/tags/lookup` present, so the grep cannot pass vacuously) and that every demo sentinel is absent.
- The privacy manifest declares DeviceID, Name and PhoneNumber for all variants (harmless in dev/e2e). The build number is verified via `CFBundleVersion` in Info.plist (Expo does not write `CURRENT_PROJECT_VERSION`).
- Accepted duplication: the demo sentinel list lives in both `mobile/scripts/check-no-demo-in-prod.sh` and `mobile/scripts/bundle-check/demo-sentinels.sh`. Extract one shared file at the next change to either.

**Rejected:**
- EAS Build/Submit: another service and account, queue and free-tier limits, for a project whose `ios/` is already generated and buildable locally.
- fastlane: more tooling (Ruby, lanes, match) than a one-person release needs.

**Trade-offs:**
- Manual and bound to Ryan's Mac; not reproducible in CI; signing depends on his logged-in Xcode.
- The script shares `ios/` with the dev and e2e scripts, so they must never run concurrently.

**Revisit when:**
- A second person releases, CI builds are needed, or external-tester cadence (90-day build expiry, frequent uploads) makes manual archives a burden.

## Export compliance outcome: first build answered (2026-12-17)

- Context: `ITSAppUsesNonExemptEncryption` is deliberately unset for the first build. Answer honestly: encryption yes, standard algorithms (HTTPS + SQLCipher AES). Each build shows "Missing Compliance" until answered.
- SQLCipher AES is non-OS encryption, so a US BIS annual self-classification report (due 1 Feb) and, if France is a territory, a French declaration may apply. Restrict TestFlight territories if needed.
- Outcome, build 1 (2026-12-17): TestFlight showed "Missing Compliance". Ryan answered the questionnaire: uses encryption; algorithm type "standard encryption algorithms instead of, or in addition to, Apple's OS encryption". Apple asked nothing further (no exemption, France or document questions) and the build went straight to Ready to Test.
- Not decided: whether any US BIS annual self-classification report applies (not asked by Apple; confirm with the platform owner before external testers or the App Store). `ITSAppUsesNonExemptEncryption` is still unset, so each new build asks the same question again until we set the key; decide the key value together with that confirmation.
