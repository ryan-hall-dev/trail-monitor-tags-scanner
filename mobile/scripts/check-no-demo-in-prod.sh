#!/usr/bin/env bash
# Proves demo code (FakeApiClient + fixtures, FakeDeviceAuthenticator, the demo control deep links)
# never reaches a production bundle (CLAUDE.md, ADR 0002).
#
#   bash scripts/check-no-demo-in-prod.sh        (from mobile/)
#
# Every bundle is built with EXPO_NO_DOTENV=1 (dotenv files are not loaded) and a cleared Metro cache.
#   1. Probe bundle of the demo-gated entry points, createApiClient, getDeviceAuthenticator and the
#      deep-link redirectSystemPath (scripts/bundle-check/demoGateProbeEntry.ts): production must
#      NOT contain any marker; demo MUST contain all of them (so the grep is meaningful).
#   2. The real app (`expo export --platform ios`): production must NOT contain any marker. The
#      demo export must contain the fixture markers once app code calls createApiClient (until
#      then it only warns), and always the demo controls marker (app/+native-intent.tsx).
# Exits non-zero on any failure.
set -euo pipefail

readonly DEMO_SENTINEL='TMT_DEMO_FIXTURE_SENTINEL'
readonly DEMO_RIDER_NAME='Zebedee Quillfeather' # DEMO_FIXTURE_DISTINCTIVE_RIDER_NAME in fixtures.ts
readonly DEMO_AUTHENTICATOR_SENTINEL='TMT_DEMO_AUTHENTICATOR_SENTINEL' # FakeDeviceAuthenticator.ts
readonly DEMO_CONTROLS_SENTINEL='TMT_DEMO_CONTROLS_SENTINEL' # demo-controls/demoControlDeepLink.ts
readonly PLACEHOLDER_API_BASE_URL='https://bundle-check.invalid'
readonly PROBE_ENTRY_FILE='scripts/bundle-check/demoGateProbeEntry.ts'
readonly REAL_CLIENT_MARKER='/api/v1/tags/lookup' # API_PATHS.lookup in src/api/schemas.ts

mobile_directory="$(cd "$(dirname "$0")/.." && pwd)"
cd "$mobile_directory"

work_directory="$(mktemp -d "${TMPDIR:-/tmp}/tmt-demo-bundle-check.XXXXXX")"
trap 'rm -rf "$work_directory"' EXIT

run_expo_for_production() {
  # Dummy signing team and build number: app.config.ts requires them for production on every expo command.
  env -u EXPO_PUBLIC_DEMO_MODE EXPO_NO_DOTENV=1 CI=1 APP_VARIANT=production \
    APPLE_TEAM_ID=TESTTEAM00 IOS_BUILD_NUMBER=1 \
    EXPO_PUBLIC_API_BASE_URL="$PLACEHOLDER_API_BASE_URL" npx expo "$@"
}

run_expo_for_demo() {
  env EXPO_NO_DOTENV=1 CI=1 APP_VARIANT=e2e EXPO_PUBLIC_DEMO_MODE=1 \
    EXPO_PUBLIC_API_BASE_URL="$PLACEHOLDER_API_BASE_URL" npx expo "$@"
}

bundle_probe() {
  local run_expo="$1" output_file="$2"
  mkdir -p "$(dirname "$output_file")"
  "$run_expo" export:embed --platform ios --entry-file "$PROBE_ENTRY_FILE" --dev false \
    --minify true --reset-cache --bundle-output "$output_file" \
    --assets-dest "$(dirname "$output_file")/assets" >"$output_file.log" 2>&1 ||
    { cat "$output_file.log"; exit 1; }
}

export_app() {
  local run_expo="$1" output_directory="$2"
  "$run_expo" export --platform ios --clear --output-dir "$output_directory" \
    >"$output_directory.log" 2>&1 || { cat "$output_directory.log"; exit 1; }
}

# grep -a also searches Hermes bytecode, whose string table stores ASCII literals verbatim.
contains_marker() {
  local marker="$1" path="$2"
  grep -r -a -q -F -e "$marker" "$path"
}

failure_count=0

expect_no_demo_markers() {
  local description="$1" path="$2"
  for marker in "$DEMO_SENTINEL" "$DEMO_RIDER_NAME" "$DEMO_AUTHENTICATOR_SENTINEL" \
    "$DEMO_CONTROLS_SENTINEL"; do
    if contains_marker "$marker" "$path"; then
      echo "FAIL: $description contains demo marker \"$marker\"."
      failure_count=$((failure_count + 1))
      return
    fi
  done
  echo "PASS: $description contains no demo markers."
}

# Any arguments after the first two: extra markers the bundle must contain too.
expect_demo_markers() {
  local description="$1" path="$2"
  shift 2
  for marker in "$DEMO_SENTINEL" "$DEMO_RIDER_NAME" "$@"; do
    if ! contains_marker "$marker" "$path"; then
      echo "FAIL: $description is missing demo marker \"$marker\", so the grep proves nothing."
      failure_count=$((failure_count + 1))
      return
    fi
  done
  echo "PASS: $description contains the demo markers (the grep is meaningful)."
}

echo "Bundling the demo-gate probe (production)..."
bundle_probe run_expo_for_production "$work_directory/probe-production/main.jsbundle"
expect_no_demo_markers "Production probe bundle" "$work_directory/probe-production/main.jsbundle"
# Guards against a vacuous pass: the probe must really contain the factory and the HTTP client.
if contains_marker "$REAL_CLIENT_MARKER" "$work_directory/probe-production/main.jsbundle"; then
  echo "PASS: Production probe bundle contains the real HTTP client."
else
  echo "FAIL: Production probe bundle is missing \"$REAL_CLIENT_MARKER\"; the probe did not bundle the factory."
  failure_count=$((failure_count + 1))
fi

echo "Bundling the demo-gate probe (demo)..."
bundle_probe run_expo_for_demo "$work_directory/probe-demo/main.jsbundle"
expect_demo_markers "Demo probe bundle" "$work_directory/probe-demo/main.jsbundle" \
  "$DEMO_AUTHENTICATOR_SENTINEL" "$DEMO_CONTROLS_SENTINEL"

echo "Exporting the app for iOS (production)..."
export_app run_expo_for_production "$work_directory/app-production"
expect_no_demo_markers "Production app export" "$work_directory/app-production"

echo "Exporting the app for iOS (demo)..."
export_app run_expo_for_demo "$work_directory/app-demo"
if grep -r -q -s --include='*.ts' --include='*.tsx' --exclude-dir=api 'createApiClient' app src; then
  expect_demo_markers "Demo app export" "$work_directory/app-demo"
elif contains_marker "$DEMO_SENTINEL" "$work_directory/app-demo"; then
  echo "PASS: Demo app export contains the demo sentinel."
else
  echo "WARN: Demo app export has no demo markers because no app code calls createApiClient yet."
fi
if contains_marker "$DEMO_CONTROLS_SENTINEL" "$work_directory/app-demo"; then
  echo "PASS: Demo app export contains the demo controls marker."
else
  echo "FAIL: Demo app export is missing \"$DEMO_CONTROLS_SENTINEL\"; the control-link grep proves nothing."
  failure_count=$((failure_count + 1))
fi

if [ "$failure_count" -gt 0 ]; then
  echo "Demo bundle check FAILED ($failure_count problem(s))."
  exit 1
fi
echo "Demo bundle check passed."
