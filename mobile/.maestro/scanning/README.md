# Maestro: scanning flows (plan task 5.1b)

Flows for the scan pipeline, result panels, history, emergency contact and settings, run against the
e2e build with the fake API (`docs/plans/scanner-app-v1.md`, Phase 5). Build and run tooling:
`mobile/scripts/e2e/README.md`. Shared subflows, deep-link controls and selectors:
`../_shared/README.md`.

## Run

```sh
cd mobile
npm run e2e:test -- <simulator-udid> .maestro/scanning                    # whole folder (~6 min)
npm run e2e:test -- <simulator-udid> .maestro/scanning/duplicate-scan.yaml
TMT_E2E_SCREENSHOT_DIRECTORY=/path/to/shots npm run e2e:test -- <udid> .maestro/scanning
```

Dark-mode screenshots of every screen (the app follows the Simulator; only touch your own device):

```sh
xcrun simctl ui <udid> appearance dark
npm run e2e:test -- <udid> .maestro/scanning/visual-tour.yaml -e THEME=dark
xcrun simctl ui <udid> appearance light
```

`THEME` only changes the screenshot names (`scanning-tour-<THEME>-NN-<screen>`). The same trick works
for Dynamic Type: `xcrun simctl ui <udid> content_size accessibility-extra-large` and
`-e THEME=a11y-xl`; reset with `content_size large`.

## What each flow proves

| Flow                    | Proves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Plan reference                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `status-panels.yaml`    | Every fixture via `debug/scan` (online): Valid with contact (name, club, Emergency details, countdown); `valid_no_contact` without the ICE button; Expired and Revoked with details + ICE; `cancelled` → Unable to verify "Unrecognised tag status"; `other_club` and `unknown` → Unable to verify "Tag not recognised"; `invalid` → Invalid QR. Unable/Invalid panels show no rider, club, contact name or phone of any fixture, and no Offline badge. 8 scans counted.                                                                                               | Decisions "Status mapping", "ICE button (Q6)"; Test plan "Permissions: club isolation"               |
| `valid-auto-reset.yaml` | The Valid panel counts down 3 → 1 and returns to the scanner with no tap; today's count goes to 1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | DESIGN.md "Result panel"                                                                             |
| `duplicate-scan.yaml`   | The same tag inside 10 s is ignored (count stays 1, no panel); after the window it is accepted again and the panel shows "Previously scanned today HH:mm"; count 2.                                                                                                                                                                                                                                                                                                                                                                                                    | Scope "10 s duplicate filter"; Decisions "History" (Q14)                                             |
| `offline-fallback.yaml` | `debug/scenario?offline=1` → the header pill reads `Offline`; `valid` verifies from the roster with the "Verified offline · synced HH:mm" badge. That needs the device's real expo-crypto SHA-256 of the QR text to equal the fixture's precomputed `qrIdHash`. `other_club`/`unknown` → Unable to verify "Not on the offline roster" with Sync now, `cancelled` → unrecognised status, all without personal data; their Offline badge shows only the roster sync time (`Offline. Synced HH:mm`), never "Verified offline". `reset=1` → the pill reads `Online` again. | Decisions "Scan fallback"; Test plan "Offline: fallback branches", "real-runtime hash check"         |
| `expired-roster.yaml`   | A 10 s roster (`rosterValidForSeconds=10` + Settings Sync now) is refused offline once expired: Unable to verify "Offline roster has expired" + Sync now, no personal data. Back online, the panel's Sync now downloads a 24 h roster ("Valid until, Tomorrow") and a Valid tag verifies online again.                                                                                                                                                                                                                                                                 | Decisions "Status mapping" (`valid_until` at every lookup); Test plan "Offline: expiry at scan time" |
| `history-to-ice.yaml`   | ICE from the Valid panel: one contact, Call button, no auto-dismiss (6 s), and the panel did not reset while ICE was open. History: per-status stats, rows newest first, no personal data on Unable/Invalid rows. A row with a contact asks for re-auth: `next=failure` shows "Couldn’t confirm it’s you…" and does not open ICE; `next=success` opens the one contact; Back returns to History.                                                                                                                                                                       | Decisions "History", "Lock (Q9)" (shared re-auth), "ICE button (Q6)"; DESIGN.md "Emergency screen"   |
| `settings-toggles.yaml` | Scan sounds / Vibration / Keep screen awake flip and survive a relaunch (no clearState); Sync now shows "Synced HH:mm"; Appearance → Dark (inline radio rows) persists and is restored to System.                                                                                                                                                                                                                                                                                                                                                                      | Decisions "Sound" (Q18), Q17, Q37                                                                    |
| `visual-tour.yaml`      | Screenshot of every reachable screen (onboarding, Scan, 5 result panels + offline badge, emergency, History, Settings, lock) for the review against `docs/design/mockups/`.                                                                                                                                                                                                                                                                                                                                                                                            | Test plan "Process"                                                                                  |

## Notes for flow authors

- `subflows/` holds helpers (`scan-payload`, `dismiss-result`, `assert-no-personal-data`,
  `shoot-result`). The folder run only picks up top-level `*.yaml`.
- Maestro's `repeat … while: notVisible: X` waits for a visible X to disappear before it re-checks.
  With the self-resetting Valid panel the loop never sees the panel, so polling loops use panels
  that stay (Expired, Unable to verify).
- `optional: true` goes inside the command map (`extendedWaitUntil: {…, optional: true}`).
- A flow-level `env:` default overrides `-e`; `visual-tour.yaml` defaults `THEME` with `evalScript`.
- The 10 s duplicate window is per Scan screen lifetime: scanning the same fixture twice within 10 s
  in one flow is silently ignored (use another fixture).
- `debug/scenario?offline=1` only makes the fake API fail; the header pill and Settings
  "Connection" follow the OS network state and still say Online.
