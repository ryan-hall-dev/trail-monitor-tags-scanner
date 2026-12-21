# Maestro: Report a tag flows (plan `docs/plans/report-tag.md`, task 4.1)

Flows for the Report a tag screen (Home -> `Report a tag`), run against the e2e build with the fake
API. Build and run tooling: `mobile/scripts/e2e/README.md`. Shared subflows, deep-link controls and
selectors: `../_shared/README.md`.

## Run

```sh
cd mobile
npm run e2e:test -- <simulator-udid> .maestro/report-tag
npm run e2e:test -- <simulator-udid> .maestro/report-tag/report-damaged.yaml
```

## Fixture numbers (demo `FakeApiClient`)

| Typed number   | Fake answer                                                          |
| -------------- | -------------------------------------------------------------------- |
| `TM-00000001`  | Reported; a repeat in the same app launch answers `already_reported` |
| `TM-00000404`  | 404: "Tag not found"                                                 |
| `TM-00000409`  | 409: "Tag cannot be reported"                                        |
| `TM-00000422`  | 422: "Invalid number" (Jest only)                                    |
| `TM-00000503`  | Server error: "Something went wrong" (Jest only)                     |
| other `TM-...` | Reported                                                             |

Find rider flows search the demo roster that `activate-demo-device` already downloads (no extra sync
step). Fixture riders: `Rowan Ashcombe` in `Demo Valley Riders` (`TM-00000011`, row id suffix
`0611b4c0...`) and in `Pinewood Pedallers` (`TM-00000012`, `7b620b37...`). `TM-00000099` is in no roster
row and the fake reports it.

The fake keeps the reported set in memory per app launch, so every flow starts with `launch-clean`.

## What each flow proves

| Flow                         | Proves                                                                                                                      |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `report-damaged.yaml`        | Continue disabled when empty; form -> confirm (number, reason, consequence line) -> send -> `Tag reported` -> Done to Home  |
| `already-reported.yaml`      | Sending `TM-00000001` twice: second result is `Already reported`                                                            |
| `tag-not-found.yaml`         | 404 shows `Tag not found`, no success; Try again returns to the form                                                        |
| `tag-conflict.yaml`          | 409 shows `Tag cannot be reported` with the admin text; only Close, returns to Home                                         |
| `validation-error.yaml`      | `ABC` shows the inline error, Continue disabled; a fixed (lowercase) number continues; Back and Cancel                      |
| `lock-on-report.yaml`        | Lock on the report screen shows only the lock screen; unlock lands on Home, not the form                                    |
| `find-rider.yaml`            | Find rider by name: rows disabled until a reason is chosen; select rider -> confirm shows name and club -> send -> reported |
| `find-rider-same-name.yaml`  | Two `Rowan Ashcombe` rows each show their club (Demo Valley Riders, Pinewood Pedallers); the second confirms as TM-00000012 |
| `number-not-in-roster.yaml`  | Typed `TM-00000099` confirms with `Not in your roster` and can still be sent (reported)                                     |
| `find-rider-no-results.yaml` | `Zzyzx` shows `No riders found` and the `Rider not in the roster?` hint                                                     |

`_helpers/` holds subflows (`open-report-tag`, `open-find-rider`, `fill-form-and-continue`, `send-report`, `dismiss-keyboard`), only called
with `runFlow`.

## Not covered here

- Offline ("Report not sent"), timeout ("may have been received"), 429, 422, 503 and 401 wipe: Jest
  only, by plan decision (no demo offline toggle is used for this screen).
- Failure-result buttons: `report-tag-close-button` (`Close`, always), `report-tag-edit-number-button`
  (404/422), `report-tag-try-again-button` (offline/timeout/429/unknown). `report-tag-done-button`
  is only the success `Done`.
