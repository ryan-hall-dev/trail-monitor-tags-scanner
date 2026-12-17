#!/usr/bin/env bash
# Builds a signed production .xcarchive for TestFlight. NEVER uploads (use Xcode Organizer).
#
#   export APPLE_TEAM_ID=...  IOS_BUILD_NUMBER=...  EXPO_PUBLIC_API_BASE_URL=https://...
#   npm run release:ios:archive          (from mobile/)
#
# WARNING: this regenerates mobile/ios (expo prebuild --clean), the same directory the dev
# (`npm run ios`) and e2e scripts use. Never run it at the same time as any of them.
#
# Env values are reported only as set/unset; the URL, team ID and codes are never printed.
# Output: build/release/TrailMonitorTags.xcarchive (ignored by git).
set -euo pipefail

readonly PRODUCTION_BUNDLE_IDENTIFIER='com.trailmonitortags.scanner'
readonly BUILD_LOG_RELATIVE_PATH='../docs/release/build-log.md'
readonly ARCHIVE_PATH='build/release/TrailMonitorTags.xcarchive'

mobile_directory="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$mobile_directory"

precondition_failure_count=0
fail_precondition() {
  echo "FAIL: $1" >&2
  precondition_failure_count=$((precondition_failure_count + 1))
}

# Highest integer in the first column of the build-log table; 0 when the file or rows are missing.
read_last_logged_build_number() {
  local highest=0 first_column
  [ -f "$BUILD_LOG_RELATIVE_PATH" ] || { echo 0; return; }
  while IFS= read -r first_column; do
    first_column="${first_column//[[:space:]]/}"
    if [[ "$first_column" =~ ^[0-9]+$ ]] && [ "$((10#$first_column))" -gt "$highest" ]; then
      highest=$((10#$first_column))
    fi
  done < <(awk -F'|' '/^\|[[:space:]]*[0-9]+[[:space:]]*\|/ { print $2 }' "$BUILD_LOG_RELATIVE_PATH")
  echo "$highest"
}

# 1. Preconditions: every one is checked before any slow step.
echo "WARNING: this rewrites mobile/ios; do not run it alongside the dev or e2e scripts."

if [ -z "${APPLE_TEAM_ID:-}" ]; then
  fail_precondition "APPLE_TEAM_ID is unset."
else
  echo "APPLE_TEAM_ID: set"
fi

if [ -z "${EXPO_PUBLIC_API_BASE_URL:-}" ]; then
  fail_precondition "EXPO_PUBLIC_API_BASE_URL is unset."
elif [[ ! "$EXPO_PUBLIC_API_BASE_URL" =~ ^https://[^[:space:]]+$ ]]; then
  fail_precondition "EXPO_PUBLIC_API_BASE_URL must be an https:// URL without spaces."
else
  echo "EXPO_PUBLIC_API_BASE_URL: set"
fi

if [ -z "${IOS_BUILD_NUMBER:-}" ]; then
  fail_precondition "IOS_BUILD_NUMBER is unset."
elif [[ ! "$IOS_BUILD_NUMBER" =~ ^[1-9][0-9]{0,8}$ ]]; then
  fail_precondition "IOS_BUILD_NUMBER must be a positive integer, no leading zeros, at most 9 digits."
else
  last_logged_build_number="$(read_last_logged_build_number)"
  if [ "$IOS_BUILD_NUMBER" -le "$last_logged_build_number" ]; then
    fail_precondition "IOS_BUILD_NUMBER ($IOS_BUILD_NUMBER) must be greater than the last build-log number ($last_logged_build_number)."
  else
    echo "IOS_BUILD_NUMBER: $IOS_BUILD_NUMBER (last logged: $last_logged_build_number)"
  fi
fi

if [ -n "${EXPO_PUBLIC_DEMO_MODE:-}" ]; then
  fail_precondition "EXPO_PUBLIC_DEMO_MODE must be unset for a release build."
fi

if [ -n "$(git status --porcelain)" ]; then
  fail_precondition "git working tree is dirty; commit or stash first so the build maps to one commit."
fi

if [ "$precondition_failure_count" -gt 0 ]; then
  echo "Refusing to build ($precondition_failure_count problem(s))." >&2
  exit 1
fi

build_commit_sha="$(git rev-parse HEAD)"
echo "Building commit $build_commit_sha (record it in docs/release/build-log.md)."

# A local dotenv file must not change the build.
export EXPO_NO_DOTENV=1

# 2. Quality gates run with the release variables removed, so tests see a neutral environment
# (check:no-demo sets its own variant and placeholder URL).
env -u APP_VARIANT -u APPLE_TEAM_ID -u IOS_BUILD_NUMBER -u EXPO_PUBLIC_API_BASE_URL -u EXPO_PUBLIC_DEMO_MODE npm run check
env -u APP_VARIANT -u APPLE_TEAM_ID -u IOS_BUILD_NUMBER -u EXPO_PUBLIC_API_BASE_URL -u EXPO_PUBLIC_DEMO_MODE npm run check:no-demo

# 3. Generate the native project and verify it before the slow archive.
echo "Running expo prebuild --clean for production..."
APP_VARIANT=production npx expo prebuild --platform ios --clean

shopt -s nullglob
project_files=(ios/*.xcodeproj/project.pbxproj)
workspaces=(ios/*.xcworkspace)
shopt -u nullglob
if [ "${#project_files[@]}" -ne 1 ] || [ "${#workspaces[@]}" -ne 1 ]; then
  echo "FAIL: expected exactly one Xcode project and one workspace under ios/." >&2
  exit 1
fi
project_file="${project_files[0]}"
workspace="${workspaces[0]}"
scheme_name="$(basename "$workspace" .xcworkspace)"

grep -q "PRODUCT_BUNDLE_IDENTIFIER = $PRODUCTION_BUNDLE_IDENTIFIER;" "$project_file" || {
  echo "FAIL: generated project does not use bundle ID $PRODUCTION_BUNDLE_IDENTIFIER." >&2
  exit 1
}
if grep "PRODUCT_BUNDLE_IDENTIFIER = " "$project_file" | grep -q -v -F "$PRODUCTION_BUNDLE_IDENTIFIER;"; then
  echo "FAIL: generated project has a bundle ID other than $PRODUCTION_BUNDLE_IDENTIFIER." >&2
  exit 1
fi
# Expo writes ios.buildNumber to Info.plist CFBundleVersion, not to CURRENT_PROJECT_VERSION.
info_plists=(ios/"$scheme_name"/Info.plist)
[ -f "${info_plists[0]}" ] || {
  echo "FAIL: ios/$scheme_name/Info.plist not found." >&2
  exit 1
}
generated_build_number="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "${info_plists[0]}" 2>/dev/null || true)"
[ "$generated_build_number" = "$IOS_BUILD_NUMBER" ] || {
  echo "FAIL: generated Info.plist CFBundleVersion does not equal IOS_BUILD_NUMBER." >&2
  exit 1
}
# The team ID is never echoed. Value may be quoted; matched as a fixed string.
if ! grep -F -e "DEVELOPMENT_TEAM = $APPLE_TEAM_ID;" -e "DEVELOPMENT_TEAM = \"$APPLE_TEAM_ID\";" "$project_file" >/dev/null; then
  echo "FAIL: generated project DEVELOPMENT_TEAM is not set to APPLE_TEAM_ID." >&2
  exit 1
fi
echo "PASS: generated project has the production bundle ID, build number and signing team."

# 4. Archive (signing needs Xcode signed in to the Apple account).
rm -rf "$ARCHIVE_PATH"
mkdir -p "$(dirname "$ARCHIVE_PATH")"
echo "Archiving (this takes several minutes)..."
APP_VARIANT=production xcodebuild archive \
  -workspace "$workspace" \
  -scheme "$scheme_name" \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE_PATH" \
  -allowProvisioningUpdates \
  CODE_SIGN_STYLE=Automatic

# 5. Inspect the finished archive.
bash scripts/release/check-archive-has-no-demo.sh "$ARCHIVE_PATH" "$IOS_BUILD_NUMBER"

cat <<NEXT_STEPS

Archive ready: mobile/$ARCHIVE_PATH (commit $build_commit_sha, build $IOS_BUILD_NUMBER). Nothing was uploaded.
Next:
  1. Open the archive in Xcode (Window > Organizer > Archives) and run "Generate Privacy Report".
  2. Distribute App > App Store Connect > Upload.
  3. Add a row to docs/release/build-log.md (build, version, date, commit, API env, notes, outcome).
NEXT_STEPS
