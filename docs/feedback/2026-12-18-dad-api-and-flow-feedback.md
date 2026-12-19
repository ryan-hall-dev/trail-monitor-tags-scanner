# Dad's feedback and API update (2026-12-18)

Source: dad, after the first TestFlight build (1.0.0 build 1, dev API). Checked against the app code on 2026-12-18; dad's new backend source has NOT been read yet, so everything about the new API is unverified.

## 1. API scan results (dad's list)

**Status 2026-12-18: done in plan `api-scan-results-alignment` (code implemented; pending the live check, task 5.2).**

- Valid: the tag is valid.
- Invalid: subscription expired, rider cancelled, tag revoked, tag does not exist, QR code invalid.
- Device revoked: the scanning device is no longer authorised.
- Unable to verify: the scanner has no active clubs assigned within its cluster.

**App today** (`mobile/src/domain/types.ts`, `mobile/src/api/errors.ts`, `mobile/src/scan/verifyScan.ts`, copy in `mobile/src/features/scan-result/scanResultCopy.ts`):
- Statuses: valid, expired, revoked, invalid_qr, unable_to_verify (reasons: unknown_tag, roster_expired, no_roster, connection_failed (unused), unrecognised_status, club_inactive).
- 401 = device revoked (the only wipe). 403 = club inactive. 404 = "Tag not recognised" (Unable to verify). Network errors fall back to the offline roster.
- The lookup response has no reason field, only `tag_status`. Anything other than valid/expired/revoked (e.g. "cancelled") shows "Unrecognised tag status".
- Differences to resolve: dad groups all Invalid reasons together while the app has separate Expired / Revoked / Invalid QR screens; 404 is Invalid for dad but Unable to verify in the app; "rider cancelled" has no mapping; "no active clubs in cluster" probably replaces the 403 club_inactive meaning (see the parked multi-club idea).
- Needs the backend repo re-read first (response shape, tag_status values, 401/403/404 semantics, roster endpoint), then `npm run test:live`.

## 2. App-side error handling (dad's list)

**Status 2026-12-18: wording done in plan `api-scan-results-alignment` (pending live check 5.2). The damaged-QR camera hint is addressed by plan `home-scan-flow` (implemented on branch `feature/home-scan-flow`; not yet released).**

- No internet / connection failure: already handled (offline roster fallback, connectivity pill).
- Outdated local roster: already handled (roster_expired, Sync now).
- Unreadable or damaged QR: gap. The camera never decoding gives no feedback and no hint; a decoded non-TMT code shows Invalid QR. Proposed: after N seconds without a decode, show a hint ("Can't read it? The tag may be damaged, ask the club").

## 3. Platform (dad's side, not this app)

- The API can identify damaged tags, but the admin platform has no way to mark a tag as damaged. Dad's platform needs it. Nothing to build in this repo.

## 4. Requested flow change

**Status 2026-12-19: addressed by plan `home-scan-flow` (implemented on branch `feature/home-scan-flow`; not yet released).**

Open app, Home screen, Scan button, camera scans, result, then two buttons: Next Scan (camera again) and Home. If Next Scan is not pressed within a set time, return to Home automatically.

**App today:** opens straight on the Scan tab (camera); tabs are Scan, History, Settings; Valid auto-resets after 3 s. A Home flow touches `mobile/app/(tabs)/_layout.tsx`, `mobile/app/(tabs)/index.tsx`, `ScannerScreen.tsx`, `useScanFlow.ts`, `ScanResultPanel.tsx`, DESIGN.md (tabs, Scan screen "7 elements", Result panel, Motion), about 10 tests and most Maestro flows under `mobile/.maestro/` (they assume the camera is the landing screen). Size: medium.

## Decisions needed (for the planning sessions)

- Keep Expired / Revoked / Invalid QR separate on screen, or merge into one Invalid with a reason line?
- Does the auto-return to Home apply to every result status, and after how many seconds?
- Does Home replace the Scan tab, or sit beside History and Settings?
- How should "cluster" and multiple clubs be treated (parked V1.1 idea)?

## Suggested order

1. API alignment (item 1 and the wording of item 2): read dad's backend first.
2. Home flow and damaged-QR hint (item 4 and the gap in item 2), after 1, because both change `ScanResultPanel` and `scanResultCopy.ts`.
3. Item 3 goes to dad.
