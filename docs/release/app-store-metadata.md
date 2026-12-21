# App Store Connect metadata (DRAFT)

Draft text for App Store Connect. Items marked CONFIRM need dad's team (platform owner). Nothing here contains real URLs, emails or codes; replace placeholders when known. Apple's field names and limits change: re-check in App Store Connect.

## Listing

| Field | Draft |
| --- | --- |
| Name (max 30 chars) | Trail Monitor Tags |
| Subtitle (max 30 chars) | Scan rider tags, fast |
| Primary category | Utilities (alternative: Sports) |
| Support URL | PLACEHOLDER: `<support page on the platform site>` (TODO: dad) |
| Privacy policy URL | PLACEHOLDER: `<privacy policy page on the platform site>` (TODO: dad; draft in `privacy-policy-draft.md`) |
| Marketing URL | Optional, not needed |
| Copyright | PLACEHOLDER: `<year> <platform owner>` |

### Description

Trail Monitor Tags Scanner is for marshals, entrance staff and responders at events that use Trail Monitor Tags.

Scan a rider's QR tag and see within about two seconds whether it is valid. If a rider needs help, reach their emergency contact with one tap, online or offline.

- Fast scanning with clear Valid and Unable to verify results
- Works offline: the day's roster is downloaded to your phone, encrypted
- One-tap emergency contact call
- Today's scan history, kept only on your phone
- Face ID protection, and a simple deactivate that wipes the device

You need a one-time activation code from your club or the Trail Monitor Tags platform to use this app. Rider data is only shown to activated scanners.

### Keywords (max 100 chars, comma separated)

trail,marshal,rider,tag,QR,scanner,emergency,safety,event,mountain bike,enduro

### Promotional text (optional)

Scan, verify, and reach a rider's emergency contact, even with no signal.

## App Privacy label (DRAFT, CONFIRM with dad's team)

Basis: the data-flow facts in `docs/plans/testflight-release.md`. The backend belongs to the platform owner, so whether this counts as "collected" under Apple's definition is for dad's team to confirm. This draft errs on the side of declaring.

Declare data types, each: **Used for App Functionality**, **Linked to the user's identity**, **Not used for tracking**.

| Apple data type | Why | Notes |
| --- | --- | --- |
| Device ID | Scanner UUID issued by the platform at activation, stored on the device | The app never sends it back; only the bearer token identifies the scanner. DAD'S TEAM: confirm whether Apple counts it as collected; if not, remove this row (and the matching manifest entry) |
| Name | Rider name shown in scan results, held on the device | Received from the platform. DRAFT: rider name is received from the platform and held on the device only (never sent back); dad's team decides whether Apple's "collected" applies. The manifest in `app.config.ts` declares it conservatively |
| Phone Number | Rider's emergency contact number | Received from the platform, used to place a call. DRAFT: held on the device only (never sent back); dad's team decides whether Apple's "collected" applies. The manifest in `app.config.ts` declares it conservatively |

> **OPEN QUESTION for Ryan and dad (confirm before the next release):** the app now sends a tag inventory number and a reason to the backend. Does the App Privacy label need an "Identifier" answer (for example Device ID or Other Identifiers) for it? Our reading: the number identifies a tag, not a person or device, and is sent only for app functionality, so probably no new data type, but the backend may link it to the reporting scanner via the bearer token. Decide and, if yes, add the matching entry to `ios.privacyManifests.NSPrivacyCollectedDataTypes` in `mobile/app.config.ts`. Until confirmed, do not ship a build with the report feature to TestFlight/App Store.

Other answers:

- Tracking: No. No data is used to track users across apps or sites.
- Analytics, advertising, third-party SDKs that collect data: none.
- GPS / precise or coarse location: not collected, never leaves the device (the app does not send it).
- Scan history: stays on the device only, never sent to the backend.
- Rider data from the device back to the backend: never sent. The tag report (inventory number and reason) is not rider data: it identifies a tag, not a person.
- Sent to the platform: activation code, generic device model name and platform (activate); the scanned QR text (online lookup); the printed tag inventory number and a reason damaged/lost/stolen (report a tag, `POST /api/v1/tags/report-damage`); the roster download (authenticated by the bearer token only, no request body); the bearer token with each authenticated request. The scanner UUID is not sent after activation.
- The privacy manifest in the app (`ios.privacyManifests.NSPrivacyCollectedDataTypes`) must match these answers.

## Export compliance (DRAFT, outcome to be recorded in ADR 0003)

- Uses encryption: **Yes**.
- Algorithms: standard only. HTTPS/TLS through the operating system, and SQLCipher (AES-256) for the local encrypted database, plus the OS Keychain. No proprietary or non-standard cryptography.
- SQLCipher is not provided by the OS, so this is likely not covered by the simplest exemption. Likely follow-ups:
  - US BIS annual self-classification report (due 1 February each year).
  - A French encryption declaration if France is an available territory. For TestFlight, restrict territories if needed.
- `ITSAppUsesNonExemptEncryption` stays unset for the first build; set it after Apple's outcome is known and record that outcome in ADR 0003.
- Answer the App Store Connect questionnaire honestly; do not pick an exemption you cannot justify.

## TestFlight Test Information

### Beta App Description

Trail Monitor Tags Scanner lets marshals, entrance staff and responders scan a rider's QR tag, see whether it is valid, and reach the rider's emergency contact, online or offline. This beta is for checking scanning, offline use and sign-in on real devices before wider use.

### What to Test (per build)

Please test on a real iPhone:
1. Activate the app with the one-time code you were given.
2. Unlock with Face ID.
3. Scan a real rider tag online. Confirm the result is correct (Valid or Unable to verify).
4. Switch on airplane mode and scan again. Confirm offline results still work.
5. Open an emergency result and check the contact call button.
6. Check Today's history.
7. Deactivate the device and confirm the app returns to the activation screen.
Tell us about anything slow, confusing or broken, and what phone and iOS version you used.

### Feedback email

PLACEHOLDER: `<feedback address>` (TODO).

## Reviewer notes (needed before external testing / App Review)

- The app requires a one-time activation code issued by the Trail Monitor Tags platform. There is no public sign-up.
- Plan: ask dad's team for a reusable or reissued review activation code (and a note on how to reissue it if spent). Enter it in the **Sign-in information** field in App Store Connect (TestFlight > Test Information, and later the App Review Information section). Never commit it to the repo or docs.
- Scanning needs real tags with real QR codes. Provide a few valid tag QR images or physical tags for the reviewer, or describe how to view the app's result screens. TODO: arrange with dad.
- Describe the camera use: the camera is used only to read QR tags. Face ID is used to unlock the app.
- Contact for reviewer: PLACEHOLDER: `<name, phone, email>` (TODO).

## Screenshot plan (for the later store listing; not needed for internal TestFlight)

- Sizes: iPhone 6.9" (for example 1320 x 2868), plus any other size App Store Connect requires at the time.
- Source: the demo build (`npm run e2e:build`) on the Simulator only, never real rider data. Use fake demo riders.
- Scenes:
  1. Scan result: Valid
  2. Scan result: Unable to verify
  3. Emergency contact screen
  4. History
- Light mode first; optionally add dark mode.
- Check each image for stray real names, numbers or URLs before upload.
