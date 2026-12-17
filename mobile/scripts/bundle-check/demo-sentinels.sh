#!/usr/bin/env bash
# Demo markers that must never appear in a production bundle. Source this file; it defines
# DEMO_SENTINELS_THAT_MUST_BE_ABSENT_FROM_PRODUCTION.
#
# DELIBERATE DUPLICATION (ADR 0003): this is a second copy of the marker list in
# scripts/check-no-demo-in-prod.sh, used by scripts/release/check-archive-has-no-demo.sh. Keep the two
# in sync until the next change to either, then extract one shared file.
DEMO_SENTINELS_THAT_MUST_BE_ABSENT_FROM_PRODUCTION=(
  'TMT_DEMO_FIXTURE_SENTINEL'
  'Zebedee Quillfeather' # DEMO_FIXTURE_DISTINCTIVE_RIDER_NAME in fixtures.ts
  'TMT_DEMO_AUTHENTICATOR_SENTINEL' # FakeDeviceAuthenticator.ts
  'TMT_DEMO_CONTROLS_SENTINEL' # demo-controls/demoControlDeepLink.ts
)
