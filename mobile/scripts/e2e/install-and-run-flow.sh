#!/usr/bin/env bash
# Boots a Simulator (if needed), installs the e2e app on it and runs Maestro flows against it.
#
#   bash scripts/e2e/install-and-run-flow.sh <simulator-udid> <flow.yaml-or-directory> [maestro test args...]
#   e.g. bash scripts/e2e/install-and-run-flow.sh A9AF9036-AF6A-42B9-8D11-10C37900B756 .maestro/smoke
#
# Build the app first (bash scripts/e2e/build-e2e-app.sh). Several runs may go at once, each on its
# own Simulator: every run targets only its UDID and writes to its own output directory.
#
# Environment (all optional):
#   TMT_E2E_APP_PATH          the .app to install (default: build-e2e-app.sh's output path)
#   TMT_E2E_SCREENSHOT_DIRECTORY  where every `takeScreenshot: <name>` PNG of the run is copied
#                             afterwards, flat, pass or fail (default: <output directory>/screenshots).
#                             Maestro 2.14 refuses paths outside its output folder, so flows pass a
#                             bare, unique name (e.g. `takeScreenshot: onboarding-activate-light`).
#   TMT_E2E_OUTPUT_DIRECTORY  Maestro's --test-output-dir (logs, commands, failure screenshots)
#                             (default: $TMPDIR/tmt-maestro/<udid>/<timestamp>)
#   TMT_E2E_SKIP_INSTALL=1    reuse the app already installed on the Simulator
set -euo pipefail

readonly E2E_BUNDLE_IDENTIFIER='com.trailmonitortags.scanner.demo'
readonly DEFAULT_E2E_APP_PATH="$HOME/Library/Developer/Xcode/DerivedData/TrailMonitorTags-e2e/Build/Products/Release-iphonesimulator/TrailMonitorTags.app"
readonly MAESTRO_EXECUTABLE="$HOME/.maestro/bin/maestro"

if [ "$#" -lt 2 ]; then
  echo "Usage: install-and-run-flow.sh <simulator-udid> <flow.yaml-or-directory> [maestro test args...]" >&2
  exit 2
fi
simulator_udid="$1"
flow_path="$2"
shift 2

mobile_directory="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$mobile_directory"

[ -e "$flow_path" ] || { echo "FAIL: flow path \"$flow_path\" does not exist." >&2; exit 2; }
[ -x "$MAESTRO_EXECUTABLE" ] || { echo "FAIL: Maestro not found at $MAESTRO_EXECUTABLE." >&2; exit 1; }
xcrun simctl list devices | grep -q "($simulator_udid)" ||
  { echo "FAIL: no Simulator with UDID $simulator_udid (see: xcrun simctl list devices)." >&2; exit 2; }

# Maestro needs Java 21 (brew openjdk@21); analytics are off for every run.
JAVA_HOME="$(brew --prefix openjdk@21)/libexec/openjdk.jdk/Contents/Home"
export JAVA_HOME MAESTRO_CLI_NO_ANALYTICS=1

e2e_app_path="${TMT_E2E_APP_PATH:-$DEFAULT_E2E_APP_PATH}"
output_directory="${TMT_E2E_OUTPUT_DIRECTORY:-${TMPDIR:-/tmp}/tmt-maestro/$simulator_udid/$(date +%Y%m%d-%H%M%S)}"
screenshot_directory="${TMT_E2E_SCREENSHOT_DIRECTORY:-$output_directory/screenshots}"
mkdir -p "$output_directory" "$screenshot_directory"

echo "Booting Simulator $simulator_udid (no-op if already booted)..."
# Headless is fine: Maestro drives the app through its XCTest driver, not the Simulator window.
xcrun simctl bootstatus "$simulator_udid" -b >/dev/null

if [ "${TMT_E2E_SKIP_INSTALL:-0}" != '1' ]; then
  [ -d "$e2e_app_path" ] ||
    { echo "FAIL: no e2e app at $e2e_app_path. Run: bash scripts/e2e/build-e2e-app.sh" >&2; exit 1; }
  echo "Installing $e2e_app_path..."
  xcrun simctl install "$simulator_udid" "$e2e_app_path"
fi
xcrun simctl get_app_container "$simulator_udid" "$E2E_BUNDLE_IDENTIFIER" >/dev/null 2>&1 ||
  { echo "FAIL: $E2E_BUNDLE_IDENTIFIER is not installed on $simulator_udid." >&2; exit 1; }

run_maestro_test() {
  "$MAESTRO_EXECUTABLE" --device "$simulator_udid" test \
    --config .maestro/config.yaml \
    --test-output-dir "$output_directory" \
    "$@"
}

# Its own invocation, so tag filters passed for the flows can never skip it: accepts iOS's
# one-time 'Open in "TMT Demo"?' deep-link alert (or a leftover one from an interrupted run).
echo "Priming the deep-link alert..."
run_maestro_test .maestro/_shared/prime-deep-link-alert.yaml >/dev/null ||
  { echo "FAIL: the deep-link alert prime flow failed (see $output_directory)." >&2; exit 1; }

echo "Running Maestro: $flow_path (output: $output_directory)"
maestro_exit_code=0
run_maestro_test "$@" "$flow_path" || maestro_exit_code=$?

# Maestro writes <output>/<run timestamp>/<flow name>/takeScreenshot/<name>.png.
find "$output_directory" -path '*/takeScreenshot/*.png' -exec cp {} "$screenshot_directory/" \;
echo "Screenshots: $screenshot_directory ($(find "$screenshot_directory" -name '*.png' | wc -l | tr -d ' ') PNG files)"
exit "$maestro_exit_code"
