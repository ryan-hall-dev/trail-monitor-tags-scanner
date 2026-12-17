#!/usr/bin/env bash
# Checks a finished TestFlight .xcarchive: no demo code in the embedded JS bundle, and the
# production identity in Info.plist. Reads the archive directly (no unzip). Never prints secrets.
#
#   bash scripts/release/check-archive-has-no-demo.sh <path-to.xcarchive> [expected-build-number]     (from mobile/)
#
# Exits non-zero on any failure.
set -euo pipefail

readonly PRODUCTION_BUNDLE_IDENTIFIER='com.trailmonitortags.scanner'
readonly REAL_CLIENT_POSITIVE_CONTROL='/api/v1/tags/lookup' # API_PATHS.lookup in src/api/schemas.ts
readonly PLIST_BUDDY='/usr/libexec/PlistBuddy'

mobile_directory="$(cd "$(dirname "$0")/../.." && pwd)"
# shellcheck source=../bundle-check/demo-sentinels.sh
source "$mobile_directory/scripts/bundle-check/demo-sentinels.sh"

if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
  echo "Usage: check-archive-has-no-demo.sh <path-to.xcarchive> [expected-build-number]" >&2
  exit 2
fi
archive_path="$1"
expected_build_number="${2:-}"
[ -d "$archive_path" ] || { echo "FAIL: archive directory not found." >&2; exit 1; }

shopt -s nullglob
app_directories=("$archive_path"/Products/Applications/*.app)
shopt -u nullglob
if [ "${#app_directories[@]}" -ne 1 ]; then
  echo "FAIL: expected exactly one .app in Products/Applications, found ${#app_directories[@]}." >&2
  exit 1
fi
app_directory="${app_directories[0]}"
javascript_bundle="$app_directory/main.jsbundle"
info_plist="$app_directory/Info.plist"
[ -f "$javascript_bundle" ] || { echo "FAIL: main.jsbundle not found in the app." >&2; exit 1; }
[ -f "$info_plist" ] || { echo "FAIL: Info.plist not found in the app." >&2; exit 1; }

failure_count=0
fail() {
  echo "FAIL: $1" >&2
  failure_count=$((failure_count + 1))
}

read_plist_value() {
  "$PLIST_BUDDY" -c "Print :$1" "$info_plist" 2>/dev/null || true
}

# grep -a also searches Hermes bytecode, whose string table stores ASCII literals verbatim.
if grep -a -q -F -e "$REAL_CLIENT_POSITIVE_CONTROL" "$javascript_bundle"; then
  echo "PASS: bundle contains the real API client (positive control)."
else
  fail "bundle is missing \"$REAL_CLIENT_POSITIVE_CONTROL\", so the demo grep would prove nothing (the Hermes string encoding may have changed; check before trusting absence results)."
fi

demo_marker_count=0
for demo_sentinel in "${DEMO_SENTINELS_THAT_MUST_BE_ABSENT_FROM_PRODUCTION[@]}"; do
  if grep -a -q -F -e "$demo_sentinel" "$javascript_bundle"; then
    fail "bundle contains demo marker \"$demo_sentinel\"."
    demo_marker_count=$((demo_marker_count + 1))
  fi
done
if [ "$demo_marker_count" -eq 0 ]; then
  echo "PASS: bundle contains no demo markers."
fi

bundle_identifier="$(read_plist_value CFBundleIdentifier)"
if [ "$bundle_identifier" != "$PRODUCTION_BUNDLE_IDENTIFIER" ]; then
  fail "bundle ID is \"$bundle_identifier\", expected $PRODUCTION_BUNDLE_IDENTIFIER."
fi

actual_build_number="$(read_plist_value CFBundleVersion)"
if [ -n "$expected_build_number" ] && [ "$actual_build_number" != "$expected_build_number" ]; then
  fail "CFBundleVersion is \"$actual_build_number\", expected $expected_build_number."
fi

if read_plist_value CFBundleURLTypes | grep -q -F 'exp+'; then
  fail "Info.plist has an exp+ URL scheme (a development-client build)."
fi

if [ "$(read_plist_value NSAppTransportSecurity:NSAllowsArbitraryLoads)" = "true" ]; then
  fail "NSAllowsArbitraryLoads is true."
fi

if [ "$failure_count" -gt 0 ]; then
  echo "Archive check FAILED ($failure_count problem(s))." >&2
  exit 1
fi
echo "PASS: Info.plist has the production identity, no exp+ scheme, ATS not disabled."
echo "Bundle ID: $bundle_identifier"
echo "Version: $(read_plist_value CFBundleShortVersionString)"
echo "Build number: $actual_build_number"
echo "Archive check passed."
