#!/usr/bin/env bash
# Builds the e2e variant (Release, APP_VARIANT=e2e, EXPO_PUBLIC_DEMO_MODE=1, bundle ID
# com.trailmonitortags.scanner.demo) for the iOS Simulator and prints the .app path on the last
# line of stdout. Installs nothing and starts no simulator or Metro (a Release build embeds its JS).
#
#   bash scripts/e2e/build-e2e-app.sh                    (from mobile/)
#   bash scripts/e2e/build-e2e-app.sh --clean-prebuild   (force `expo prebuild --clean`)
#
# Idempotent: `expo prebuild --clean` runs only when ios/ is missing or was generated for another
# variant (e.g. after `npm run ios`), or with --clean-prebuild (e.g. after app.config.ts or native
# dependency changes). xcodebuild then builds incrementally into a fixed DerivedData directory
# outside the repo (override with TMT_E2E_DERIVED_DATA_DIRECTORY).
# Never run two builds at the same time: they share ios/ and the DerivedData directory.
set -euo pipefail

readonly E2E_BUNDLE_IDENTIFIER='com.trailmonitortags.scanner.demo'
readonly XCODE_WORKSPACE='ios/TrailMonitorTags.xcworkspace'
readonly XCODE_SCHEME='TrailMonitorTags'
readonly XCODE_PROJECT_FILE='ios/TrailMonitorTags.xcodeproj/project.pbxproj'
readonly DEFAULT_DERIVED_DATA_DIRECTORY="$HOME/Library/Developer/Xcode/DerivedData/TrailMonitorTags-e2e"

mobile_directory="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$mobile_directory"

force_clean_prebuild=false
case "${1:-}" in
  '') ;;
  --clean-prebuild) force_clean_prebuild=true ;;
  *)
    echo "Unknown argument \"$1\". Usage: build-e2e-app.sh [--clean-prebuild]" >&2
    exit 2
    ;;
esac

derived_data_directory="${TMT_E2E_DERIVED_DATA_DIRECTORY:-$DEFAULT_DERIVED_DATA_DIRECTORY}"
build_log_file="$derived_data_directory/last-build.log"
mkdir -p "$derived_data_directory"

# EXPO_NO_DOTENV keeps the build hermetic: a local .env can never switch the variant or demo mode.
export APP_VARIANT=e2e EXPO_PUBLIC_DEMO_MODE=1 EXPO_NO_DOTENV=1 CI=1

ios_project_is_e2e_variant() {
  [ -f "$XCODE_PROJECT_FILE" ] &&
    grep -q "PRODUCT_BUNDLE_IDENTIFIER = $E2E_BUNDLE_IDENTIFIER;" "$XCODE_PROJECT_FILE"
}

if [ "$force_clean_prebuild" = true ] || ! ios_project_is_e2e_variant; then
  echo "Running expo prebuild --clean for the e2e variant..." >&2
  npx expo prebuild --platform ios --clean >&2
fi
ios_project_is_e2e_variant || {
  echo "FAIL: ios/ is not configured for $E2E_BUNDLE_IDENTIFIER after prebuild." >&2
  exit 1
}

echo "Building the e2e app with xcodebuild (log: $build_log_file)..." >&2
# arm64 only: every supported Mac running these Simulators is Apple silicon, and a generic
# Simulator destination would otherwise also build x86_64.
if ! xcodebuild \
  -workspace "$XCODE_WORKSPACE" \
  -scheme "$XCODE_SCHEME" \
  -configuration Release \
  -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$derived_data_directory" \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=NO \
  build >"$build_log_file" 2>&1; then
  tail -n 60 "$build_log_file" >&2
  echo "FAIL: xcodebuild failed (full log: $build_log_file)." >&2
  exit 1
fi

e2e_app_path="$derived_data_directory/Build/Products/Release-iphonesimulator/$XCODE_SCHEME.app"
built_bundle_identifier="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$e2e_app_path/Info.plist")"
if [ "$built_bundle_identifier" != "$E2E_BUNDLE_IDENTIFIER" ]; then
  echo "FAIL: built app has bundle ID $built_bundle_identifier, expected $E2E_BUNDLE_IDENTIFIER." >&2
  exit 1
fi
echo "$e2e_app_path"
