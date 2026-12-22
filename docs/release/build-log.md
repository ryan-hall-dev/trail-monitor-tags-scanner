# Build log

One row per build uploaded to App Store Connect. Add the row right after each upload.

- Build numbers are monotonic integers and are never reused, even if an upload fails or a build is rejected. The next build number must be greater than the highest number in the first column.
- The release script reads the largest integer in the first column of the data rows, so keep the first column to the bare number and keep the header and separator rows exactly as they are.
- "API env" is a label only (`dev` or `prod`). Never write a URL, token or activation code here.
- "Commit" is the short git SHA the script prints for a clean tree.

| Build | Version | Date | Commit | API env | Notes | Outcome |
| ----- | ------- | ---- | ------ | ------- | ----- | ------- |
| 1 | 1.0.0 | 2026-12-17 | 99d8c6e | dev | Internal Only upload via Xcode Organizer. dSYM warnings for prebuilt React/Expo frameworks (harmless). Missing Compliance shown in TestFlight: answered "standard encryption algorithms" (see ADR 0003); Apple asked nothing further. Group: Core testers (2 internal testers). | Ready to Test; installed on dad's iPhone, Ryan installing |
| 2 | 1.0.0 | 2026-12-21 | d0ec45c | dev | Home screen flow, new scan-result API fields, live contract check passed. Uploaded via Organizer (Internal Only). | Ready to Test |
| 3 | 1.0.0 | 2026-12-21 | efa32c6 | dev | Report a tag (damaged, lost, stolen) and Find rider by name; roster DB migration 4 (first launch after update needs connectivity to re-sync). Uploaded via Organizer (Internal Only). | Uploaded; processing/Ready to Test not yet confirmed here |
