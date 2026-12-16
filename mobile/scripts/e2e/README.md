# e2e: Maestro on the iOS Simulator

The flows run against the **e2e variant**: a Release build with `APP_VARIANT=e2e` and
`EXPO_PUBLIC_DEMO_MODE=1`, bundle ID `com.trailmonitortags.scanner.demo`, URL scheme
`trailmonitortags-demo`. It uses the fake API, the fake authenticator and the demo deep links, and
needs no Metro (the JS is embedded).

Flow selectors, subflows and deep-link control syntax: `mobile/.maestro/_shared/README.md`.

## Prerequisites

- Xcode with iOS Simulator runtimes. Run `xcrun simctl list devices` to get the UDIDs.
- Java 21 (`brew install openjdk@21`) and Maestro 2.14 at `~/.maestro/bin/maestro`. The scripts set
  `JAVA_HOME` and `MAESTRO_CLI_NO_ANALYTICS=1` themselves.
- `npm ci` in `mobile/`.

## 1. Build (once, then after any app change)

```sh
cd mobile
npm run e2e:build                         # = bash scripts/e2e/build-e2e-app.sh
npm run e2e:build -- --clean-prebuild     # after app.config.ts / native dependency changes
```

- The script prints the `.app` path on its last line:
  `~/Library/Developer/Xcode/DerivedData/TrailMonitorTags-e2e/Build/Products/Release-iphonesimulator/TrailMonitorTags.app`.
- The first build takes about 3.5 min. It runs `expo prebuild --clean` only when `ios/` is missing or
  belongs to another variant (for example after `npm run ios`). A JS-only rebuild takes about 15 s.
- The xcodebuild log is in `last-build.log` next to the DerivedData folder.
- **Run one build at a time.** Builds share `ios/` and DerivedData. Running flows in parallel is fine.
- `npm run ios:e2e` (prebuild + `expo run:ios --configuration Release`) still works too. It
  also installs and launches the app on a Simulator.

## 2. Run flows

```sh
npm run e2e:test -- <simulator-udid> <flow.yaml | flow-directory> [extra maestro test args]
# e.g.
npm run e2e:test -- A9AF9036-AF6A-42B9-8D11-10C37900B756 .maestro/smoke
TMT_E2E_SCREENSHOT_DIRECTORY=/path/to/shots npm run e2e:test -- 0518E7C9-2D80-4B5A-A144-A1AA61C52E98 .maestro/scanning --include-tags=smoke
```

The script (`install-and-run-flow.sh`) runs these steps:

1. Boots the Simulator headless, if needed. Xcode 27 has no Simulator.app window, and none is
   needed.
2. Installs the built `.app`.
3. Runs `.maestro/_shared/prime-deep-link-alert.yaml` as its own Maestro run. It accepts iOS's
   one-time `Open in "TMT Demo"?` alert for custom-scheme links, including any alert left over
   from an interrupted run.
4. Runs your flows with `maestro --device <udid> test --config .maestro/config.yaml`.
5. Copies every `takeScreenshot` PNG into one flat folder, and exits with Maestro's exit code.

| Env var                        | Default                                  | Meaning                                                                                   |
| ------------------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| `TMT_E2E_SCREENSHOT_DIRECTORY` | `<output>/screenshots`                   | Where `takeScreenshot` PNGs are copied                                                    |
| `TMT_E2E_OUTPUT_DIRECTORY`     | `$TMPDIR/tmt-maestro/<udid>/<timestamp>` | Maestro `--test-output-dir`: logs, `commands.json`, the failure hierarchy and screenshots |
| `TMT_E2E_APP_PATH`             | the build script's output                | `.app` to install                                                                         |
| `TMT_E2E_SKIP_INSTALL=1`       | off                                      | Reuse the installed app                                                                   |

## Parallel runs (two flow authors)

- Use one Simulator per person, for example iPhone 17 Pro `A9AF9036-AF6A-42B9-8D11-10C37900B756`
  and iPhone 17 Pro Max `0518E7C9-2D80-4B5A-A144-A1AA61C52E98`.
- Each run targets only its UDID and writes to its own output directory. Concurrent runs were
  verified on these two devices.
- Use distinct screenshot names, or separate `TMT_E2E_SCREENSHOT_DIRECTORY` folders.
- Don't rebuild while the other person is installing. Building does not affect a run already in
  progress.

## Debugging

- Failure details are in the debug output path that Maestro prints: `commands.json`,
  `screen-hierarchy/`, `logs/maestro.log`.
- Current screen hierarchy:
  `JAVA_HOME=$(brew --prefix openjdk@21)/libexec/openjdk.jdk/Contents/Home MAESTRO_CLI_NO_ANALYTICS=1 ~/.maestro/bin/maestro --device <udid> hierarchy`
- Quick screenshot: `xcrun simctl io <udid> screenshot /path/shot.png`
- When finished: `xcrun simctl shutdown <udid>`
