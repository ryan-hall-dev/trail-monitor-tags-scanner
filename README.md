# Trail Monitor Tags: Scanner App

An iPhone app (built to be Android-ready) for marshals, entrance staff and responders at trail events.

- Scan a rider's QR tag with the phone camera.
- See within about 2 seconds whether the tag is valid, expired, revoked or could not be verified.
- Reach the rider's emergency contact with one tap, online or offline.

The app lives in [`mobile/`](mobile/). Setup, commands and tests are in [`mobile/README.md`](mobile/README.md).

## How it fits with the backend

- The Trail Monitor Tags platform (owned by Ryan's dad) owns riders, tags, clubs, activation codes and revocation.
- The app only uses four API calls: **activate** a device, **look up a tag**, **download the roster** (the offline list of tags), **report a tag** as damaged, lost or stolen.
- The backend stores no scans. The scan history lives only on the phone and clears at local midnight.
- The app never sends rider data, GPS or scan records to the backend. A tag report sends only the printed inventory number and a reason (damaged, lost or stolen).
- Offline, the app checks the tag against an encrypted copy of the roster that expires after about 24 hours.

## Repo map

| Path | What it is |
| --- | --- |
| `mobile/` | The Expo / React Native app, its tests and its end-to-end flows |
| `docs/plans/` | Feature plans and the discovery notes (the agreed decisions) |
| `docs/decisions/` | Architecture decision records (ADRs) |
| `docs/design/` | Approved screen mockups |
| `docs/ROADMAP.md` | Index of plans and their status |
| `DESIGN.md` | The UI design system (colours, components, screens) |
| `CLAUDE.md` | Project rules for the AI coding assistant |
| `Brand/` | Logos and brand assets |

## Status

V1 is built (all screens, offline roster, lock, demo mode). Automated checks pass, and the app runs in the iOS Simulator against a fake backend.

**Verified (Simulator, demo mode):**
- 18 Maestro flows, all passing (smoke 3, onboarding-security 7, scanning 8). Onboarding-security covers: activation, rejected and expired codes, lock and unlock, revoke wipe, deactivation, deep links blocked while locked, passcode-required screen.
- Scanning flows cover all scan result panels, the offline fallback (real hash lookup), expired roster, history to emergency contact, and the settings toggles, driven by test deep links.
- Typecheck, lint and the Jest suite (`npm run check`).
- The production bundle contains none of the demo code (`npm run check:no-demo`).

**Not yet verified:**
- The camera scanning a real printed QR, the torch, sound and haptics, and the silent switch (needs a physical iPhone).
- Real Face ID and Keychain behaviour (physical iPhone).
- TestFlight / App Store release: the production bundle ID is `com.trailmonitortags.scanner` and the process is in [`docs/release/testflight-checklist.md`](docs/release/testflight-checklist.md), but the app has not run on a physical iPhone until the first TestFlight install.
- Android (not built or tested).
- **The live backend contract.** Plan task 6.1 passed on 2026-12-17: activate, roster and lookup all matched the app's schemas against dad's live platform. Still unconfirmed: the error statuses (not exercised live) and live DB/RLS behaviour. See "Connecting to dad's backend" in [`mobile/README.md`](mobile/README.md).

## Links

- Plan: [`docs/plans/scanner-app-v1.md`](docs/plans/scanner-app-v1.md)
- Discovery and API contract: [`docs/plans/scanner-app-discovery.md`](docs/plans/scanner-app-discovery.md)
- Roadmap: [`docs/ROADMAP.md`](docs/ROADMAP.md)
- ADRs: [0001 offline roster storage](docs/decisions/0001-offline-roster-storage.md), [0002 API client and demo mode](docs/decisions/0002-api-client-and-demo-mode.md)
- Design: [`DESIGN.md`](DESIGN.md)
