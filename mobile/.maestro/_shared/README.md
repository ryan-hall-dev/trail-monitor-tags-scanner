# Maestro: shared subflows, deep-link controls and selectors

For the Phase 5 flow authors (`.maestro/onboarding-security/`, `.maestro/scanning/`). How to build and
run: `mobile/scripts/e2e/README.md`.

## Subflows (call with `runFlow`, paths relative to your flow file)

| File                         | What it does                                                                                                                                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `launch-clean.yaml`          | `launchApp` with `clearState` + `clearKeychain`. Fake API and fake authenticator scenarios are back to their defaults too (they live in memory). Start every flow with it. |
| `activate-demo-device.yaml`  | Clean app → types the fake demo code `DEMO-ACTIVATE` → "Device activated" → first unlock → "Roster ready" → Start scanning → Home (`today-scan-count` visible). ~15 s.     |
| `deep-link.yaml`             | Opens `trailmonitortags-demo://${LINK}` and waits ~1 s. Pass `env: { LINK: 'debug/...' }`.                                                                                 |
| `prime-deep-link-alert.yaml` | Not for flows. The run script runs it first, to accept iOS's one-time `Open in "TMT Demo"?` alert.                                                                         |

```yaml
- runFlow: ../_shared/launch-clean.yaml
- runFlow: ../_shared/activate-demo-device.yaml
- runFlow:
    file: ../_shared/deep-link.yaml
    env:
      LINK: 'debug/scenario?offline=1'
```

Screenshots: use `takeScreenshot: <unique-name>` with a bare name (no path; Maestro 2.14 rejects
paths outside its output folder). The run script copies every PNG to `TMT_E2E_SCREENSHOT_DIRECTORY`.
Prefix names with your folder (e.g. `scanning-valid-light`) so the two suites never collide.

## Deep-link controls (e2e/demo build only)

Every non-demo build rejects all of these to `/` and leaves them out of the bundle
(`scripts/check-no-demo-in-prod.sh`). Parameters are strict: an unknown key, an unknown value, or a
link that changes nothing is rejected to `/` (which opens Home when unlocked), and nothing
from it is applied.

| Link                                                                                                       | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Works when                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `debug/scenario?revoked=1\|0&offline=1\|0&rosterValidForSeconds=<0..2592000>&latencyMs=<0..60000>&reset=1` | Fake API scenario. Any subset of the keys. `reset=1` restores the defaults first, then applies the other keys. Changes persist until reset or relaunch. Defaults: not revoked, online, roster valid 24 h, 0 ms latency. `offline=1` also shows the app as offline (Scan pill and Settings `Connection, Offline`) until `offline=0` or `reset=1`.                                                                                                                                                                                                                                                   | Any screen; stays on the current screen.                                                                                               |
| `debug/authenticator?passcodeSet=1\|0&next=success\|failure\|cancel`                                       | Fake authenticator. `next` is the result of every later unlock prompt (`failure` = authentication_failed, `cancel` = user_cancel). `passcodeSet` also re-checks the passcode at once, so `passcodeSet=0` on an activated device shows "Set a device passcode".                                                                                                                                                                                                                                                                                                                                     | Any screen; stays on the current screen.                                                                                               |
| `debug/lock`                                                                                               | Locks now (the same as the idle/background lock). No parameters.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Any screen.                                                                                                                            |
| `debug/scan?payload=<key or 64 hex>`                                                                       | Feeds a payload into the scan pipeline. Keys: `valid`, `valid_no_contact`, `expired`, `not_yet_valid`, `revoked`, `rider_inactive`, `rider_cancelled`, `tag_damaged`, `cancelled`, `other_club`, `unknown`, `invalid`. `not_yet_valid` is an Expired screen with the reason line `Not valid yet`; `rider_inactive`, `rider_cancelled` and `tag_damaged` are Revoked screens with `Subscription not active`, `Rider cancelled` and `Tag damaged. Ask the club.`; `expired` shows `Tag expired` and `revoked` `Tag revoked`. `cancelled` is the kept unrecognised-status fixture (Unable to verify). | Works only on a mounted camera (`/scan`; use the `scan-payload` subflow). Rejected while locked, not activated, onboarding or revoked. |

No link can unlock. There is no `debug/sync`: tap "Sync now" in Settings, or the sync pill
(`Sync now. Synced HH:MM`) on the Scan tab.

Things to know:

- **The lock screen prompts automatically, and the fake authenticator succeeds by default.** So
  `debug/lock` on its own unlocks again at once. To see or test the lock, send
  `debug/authenticator?next=failure` (or `cancel`) first. The lock screen then shows
  `Couldn’t unlock. Tap Unlock to try again.` After that, send `next=success` and tap `Unlock`.
  Verified on the Simulator.
- **Every result auto-returns to Home** (Valid after 10 s, the others after 30 s; countdown `Returning to Home in Ns`, `id: scan-result-auto-reset`). Never wait it out: assert, then tap `Next Scan` (`scan-result-scan-next`) or `Home` (`scan-result-home`), or call the `scanning/subflows` `dismiss-result` / `go-home`.
- `revoked=1` takes effect on the next authenticated call (a sync or lookup). For example, Settings
  → `Sync now` leads to "Access revoked" (smoke `scenario-deep-link.yaml`).
- `rosterValidForSeconds` applies to the NEXT roster download, so sync after setting it.

## Selectors (seen in `maestro hierarchy` on the e2e build, iOS 26.5)

`id:` = testID (Maestro treats it as a regex). Plain text = accessibility label or visible text.
On iOS, a `Text` inside a touchable is merged into the touchable's label.

**Root:** `id: root-gate` (always present).

**Activate** (`/(onboarding)/activate`)

- Title text `Activate this device`; subtitle `Enter the single-use code from your platform admin.`
  A device that is already activated but has not finished onboarding shows `Finish setup` instead.
- `id: activation-code-input` (label `Activation code`, also shown as a visible label above the
  field); `id: activate-button` (label `Activate`)
- `id: activation-error`. Texts (curly apostrophes): rejected
  `That code isn’t valid, has expired or was already used. Ask your platform admin for a new one.` (one message for every bad code: invalid, used, revoked or expired); offline
  `Couldn’t reach the server. Check your connection and try again.` Only a 422 counts as a rejected
  code: a 404 (wrong URL, dead tunnel, missing route) reads as "Couldn’t reach the server". A 429
  reads `Too many tries. Wait a minute and try again.` (not reachable in demo mode).
- Footer `Internet required for setup.`
- After `inputText`, call `hideKeyboard` before tapping Activate.

**Activated** (`/(onboarding)/activated`): `Device activated`, then
the club cluster name as subtitle (`Demo Valley Cluster`, from the activate response `club_cluster.name`; if a response ever
lacks it, `Your club’s details download in the next step.` shows instead), `id: first-unlock-button` (`Unlock and continue`, or `Try again` after a failure), `id: first-unlock-error`.

**Roster ready** (`/(onboarding)/roster-ready`): title `Downloading roster` / `Roster ready` /
`Roster not downloaded`; `id: roster-summary`; `id: start-scanning-button` (`Start scanning`);
`id: roster-sync-error`; `id: retry-sync-button`; `id: continue-without-roster-button`
(`Continue anyway (online lookups only)`); camera step `id: allow-camera-button` /
`id: camera-permission-granted` / `id: camera-permission-denied` / `id: open-settings-button`.

**Tab bar:** `Home`, `History`, `Settings` (tap by text). The camera is the full-screen route `/scan`, opened from Home (`id: home-scan-button`); `id: scanner-home-button` leaves it.

**Home tab:** `id: home-scan-button`, `id: home-report-tag-button` (`Report a tag`, opens `/report-tag`), `id: today-scan-count` (label `0 scans today` / `1 scan today` / `N scans today`), header with club cluster and connectivity pill.

**Camera (`/scan`)**

- `id: scanner-content`. Header: `Trail Monitor Tags`, club cluster `Demo Valley Cluster`, `Online` / `Offline`
  (neither while the network state is still unknown), sync pill `Sync now. Synced HH:MM`
  (`Synced 15 Dec HH:MM` when the last sync was not today). With no usable roster it reads
  `Sync now. No offline roster`; after a failed sync `Sync now. Sync failed. Synced HH:MM`. The header stays visible above a result (it is not inside
  `scanner-content`), so the cluster name shows on every result panel too (a rider's own club, `Demo Valley Riders`, shows only inside Valid/Expired/Revoked panels).
- Decorative icons (status glyphs, connectivity dot, chevrons, button icons) are hidden from
  accessibility, so they are NOT in the hierarchy: their testIDs (e.g. `connectivity-icon-online`,
  `scan-result-status-icon-<ionicon>`, `history-row-chevron-<uuid>`) only work in Jest. Assert the
  labelled element instead.
- `Torch`, `id: scanner-home-button`.
- `id: scan-frame` is hidden from accessibility (decorative), so it is NOT findable. Assert
  `today-scan-count` instead.

**Scan result overlay**

- `id: scan-result-overlay`, `id: scan-result-panel`
- `id: scan-result-status` (label `Valid` / `Expired` / `Revoked` / `Unable to verify` /
  `Invalid QR`)
- Rider name and club appear as plain text (e.g. expired fixture: `Barnaby Fernsworth`,
  `Demo Valley Riders`). Never on Unable to verify or Invalid QR (scope a club check to the panel
  with `childOf: { id: 'scan-result-panel' }`: the header above shows the device's cluster).
- `id: scan-result-emergency-contact` (`Emergency details`), `id: scan-result-scan-next` (`Next Scan`), `id: scan-result-home` (`Home`),
  `id: scan-result-sync-now`, `id: scan-result-auto-reset` / `id: scan-result-auto-reset-bar` (every status),
  `id: scan-result-offline-badge` (label starts `Offline`: `Offline. Verified offline · synced HH:MM` on an
  offline Valid/Expired/Revoked; `Offline. Synced HH:MM` on an offline Unable to verify). Offline
  unknown tag: `Not on the offline roster` with Sync now. Online unknown tag (lookup 404): Invalid QR titled `Tag not found`;
  a malformed payload: Invalid QR titled `This isn’t a Trail Monitor Tags code`. Expired/Revoked show a reason line under the rider. Countdown text `Returning to Home in 10s` (Valid) / `30s` (others), counting down (with VoiceOver on, no auto-return and `Tap Next Scan to continue.`).

**Emergency details** (`/emergency/[historyId]`): `id: emergency-title` (`Emergency details`; the
result panel's button has the same text, so wait for this id), `id: emergency-call` (label `Call <name>`),
`id: emergency-call-unavailable`, `id: emergency-back`, `id: emergency-loading`, `id: emergency-unavailable`.

**History tab**

- `id: history-list`; `Today, this device`; `id: history-stats` with `N scan(s) today, M unique rider(s)`, and per
  status `Valid, 0`, `Expired, 1`, `Revoked, 0`, `Unable to verify, 0`, `Invalid QR, 0`; `Recent scans`. An Invalid QR row reads `HH:MM, Invalid QR, Invalid QR[, Online]` (an unknown tag and a malformed payload look the same).
- Rows: `id: history-row-<uuid>` with the row label (e.g. `HH:MM, Valid, <name>, <club>, Online`).
  Use `id: 'history-row-.*'` plus `text:` (or tap the label regex) to open a row.
- Failed re-auth: `id: history-reauth-failed`, a banner over the top of the list (rows do not move)
  with `Couldn’t confirm it’s you. Tap the scan again to view the emergency contact.` and a `Dismiss` button.

**Report a tag** (`/report-tag`, flows in `report-tag/`): `id: report-tag-screen`, title `Report a tag`.
Form: `id: report-tag-number-input` (label `Inventory number`; `hideKeyboard` fails here in the Simulator, so tap the title via `report-tag/_helpers/dismiss-keyboard.yaml` after `inputText`),
`id: report-tag-number-error` (`Enter the number printed on the tag, starting with TM-.`, shown after the field loses focus),
radio rows `id: report-tag-reason-damaged|lost|stolen` (`Damaged` / `Lost` / `Stolen`, `selected` when chosen),
`id: report-tag-continue-button` (`Continue`, disabled until a valid number and a reason), `id: report-tag-cancel-button`.
Confirm step: `id: report-tag-confirm` (rows are single elements labelled `Inventory number, TM-...` and `Reason, Damaged`; also `This revokes the tag now. The rider needs a replacement.`),
`id: report-tag-send-button` (`Send report`), `id: report-tag-back-button` (`Back`).
Result: `id: report-tag-result` with the title (`Tag reported`, `Already reported`, `Tag not found`,
`Tag cannot be reported`, ...); success shows `id: report-tag-done-button` (`Done`); failure shows
`id: report-tag-close-button` (`Close`, always); plus `id: report-tag-edit-number-button` (`Edit number`, 404 and 422, returns to the form with the number kept) or `id: report-tag-try-again-button` (`Try again`, offline/timeout/429/unknown only). 409 and 403 show only Close.
Find rider mode (flows `find-rider*.yaml`): `id: report-tag-switch-mode-button` (`Find rider by name` / `Enter number instead`), `id: report-tag-rider-search-input` (label `Rider name`), `id: report-tag-rider-search-message` (`No riders found`, or the no-roster / unreadable-roster text), the hint `Rider not in the roster? Let them continue and contact Trail Monitor.`, `Choose a reason to select a rider.` while no reason is set, and result rows `id: report-tag-rider-result-<qrIdHash>` (label `<name>, <club>`, disabled until a reason is chosen). On the confirm step a roster hit adds `id: report-tag-roster-match-name` and `id: report-tag-roster-match-club`; a number not on the roster adds `id: report-tag-roster-match-not-found` (`Not in your roster`). Same-name fixtures: `Rowan Ashcombe` in `Demo Valley Riders` (`TM-00000011`) and `Pinewood Pedallers` (`TM-00000012`). `TM-00000099` is not in the roster and reports fine.
Demo fixture numbers: `TM-00000001` (repeat = already reported), `TM-00000404` (404), `TM-00000409` (409); the fake's state lasts one app launch.

**Settings tab** (labels are `<label>, <value>`)

- `Club cluster, Demo Valley Cluster`, `Scanner ID, 0d3e0000`, `Device status, Active`
- `Roster, Synced HH:MM`, `Valid until, Tomorrow HH:MM`, `Connection, Online` (`Offline`, or
  `Checking…` before the network state is known), `Sync now`
- Switches `Scan sounds` / `Vibration` / `Keep screen awake` (value `1`/`0`; checked state is in the hierarchy)
- `Appearance` with three radio rows `id: appearance-option-system|light|dark` (labels `System` /
  `Light` / `Dark`; the chosen one is `selected`), `Version`, `Deactivate this device` (power icon). The
  confirm alert is `Deactivate this device?` with the button `Deactivate`. A failed re-auth shows
  `id: deactivation-error` (`Face ID or passcode didn’t confirm it’s you. This device is still active.`)
  above the button and scrolls it into view.

**Blocking screens** (lock, revoked, passcode required): Forest header with the logo only, no club
name. Each has a header text and buttons as below.

**Lock:** `id: lock-screen`, `Trail Monitor Tags is locked`, `Use Face ID or your device passcode to continue.`,
`Unlock`, failure `Couldn’t unlock. Tap Unlock to try again.` (curly apostrophe). Padlock icon; no
club name (by design, no personal data before unlock).

**Revoked:** `id: revoked-screen`, `Access revoked`, `Enter new activation code`.

**Passcode required:** `id: passcode-required-screen`, `Set a device passcode`, `Open Settings`,
`I’ve set a passcode` (curly apostrophe).

**Other:** `id: privacy-cover` (shows while inactive, e.g. under a system alert), `id: app-startup-failed`.

To inspect any screen yourself, with the app on that screen:
`JAVA_HOME=$(brew --prefix openjdk@21)/libexec/openjdk.jdk/Contents/Home MAESTRO_CLI_NO_ANALYTICS=1 ~/.maestro/bin/maestro --device <udid> hierarchy`
