# Maestro: onboarding and security flows (plan task 5.1a)

These flows run against the e2e build (fake API, fake authenticator, demo deep links). Each flow starts from
`_shared/launch-clean.yaml` (`clearState` + `clearKeychain`). Build and harness details are in
`mobile/scripts/e2e/README.md`. Selectors and deep-link syntax are in `../_shared/README.md`.

## Run

```sh
cd mobile
TMT_E2E_SCREENSHOT_DIRECTORY=/path/to/shots npm run e2e:test -- <simulator-udid> .maestro/onboarding-security
# one flow:
npm run e2e:test -- <simulator-udid> .maestro/onboarding-security/lock-and-unlock.yaml
```

The whole folder takes about 4 to 5 minutes on an iPhone 17 Pro Simulator. Every flow is tagged
`onboarding-security`. Helper subflows live in `_helpers/`. `record-one-valid-scan` calls the `scanning/subflows` contract (`scan-payload`, `go-home`) and taps Home rather than waiting for the auto-return. Maestro's `'*'` glob is not recursive,
so they never run as flows of their own.

## Flows

| Flow                          | What it proves                                                                                                                                                                                                                                                                                                           | Test plan item                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| `activate-success.yaml`       | `DEMO-ACTIVATE` goes Activate → Device activated → first unlock → Roster ready → Home (club, Online, 0 scans). No onboarding screen shows rider or contact data.                                                                                                                                                         | Activation (Maestro)                              |
| `activate-rejected.yaml`      | A wrong code shows the one rejected message (the backend does not tell bad, used and expired codes apart) and the field keeps the code. `DEMO-ACTIVATE` then succeeds.                                                                                                                                                   | Activation: a rejected code never wipes or blocks |
| `lock-and-unlock.yaml`        | `debug/lock` with a cancelled or failed prompt shows the lock screen with the retry message and no club or rider data. Tapping Unlock again while it still fails stays locked. Changing the authenticator never unlocks on its own. Unlock after `next=success` returns to Home.                                         | Permissions: lock and re-auth                     |
| `revoked-wipe.yaml`           | With `revoked=1`, Settings → Sync now wipes the device and shows Access revoked with no personal data. A relaunch still shows Access revoked (persisted notice). "Enter new activation code" leads to Activation, and a relaunch then shows Activation. Re-activating gives an empty History (the earlier scan is gone). | Permissions: revocation wipe; Data: complete wipe |
| `deactivate.yaml`             | The confirmation shows the exact warning. Cancel, or a failed re-auth (with its message), keeps the device active and its history. A successful re-auth wipes to Activation. A relaunch shows Activation, and History is empty after re-activation.                                                                      | Deactivation; Data: complete wipe                 |
| `deep-link-while-locked.yaml` | Before activation and while locked, `debug/scan?payload=valid` and `emergency/someid` leave the Activation or lock screen in place with no overlay, ICE screen or personal data. After unlocking, nothing was queued: 0 scans and an empty History.                                                                      | Permissions: a blocked deep link while locked     |
| `passcode-required.yaml`      | `passcodeSet=0` shows the blocking "Set a device passcode" screen with no personal data. "I've set a passcode" with none set shows the hint and the screen stays. `passcodeSet=1` returns to the tabs. On a locked app the passcode screen takes priority, then the lock screen comes back.                              | Permissions: no-passcode handling                 |

The real Face ID and Keychain enforcement are not covered here: they need a physical iPhone (see the plan's Test plan).

## Screenshots (bare names, copied flat by the run script)

`onboarding-security-activate-empty`, `-activate-filled`, `-activated`, `-roster-ready`, `-home-tab`,
`-activate-rejected`, `-locked-after-cancel`, `-locked-after-failure`,
`-access-revoked`, `-history-empty-after-revoke`, `-deactivate-confirm`,
`-deactivate-reauth-failed`, `-locked-after-deep-links`, `-passcode-required`.
