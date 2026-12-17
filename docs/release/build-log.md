# Build log

One row per build uploaded to App Store Connect. Add the row right after each upload.

- Build numbers are monotonic integers and are never reused, even if an upload fails or a build is rejected. The next build number must be greater than the highest number in the first column.
- The release script reads the largest integer in the first column of the data rows, so keep the first column to the bare number and keep the header and separator rows exactly as they are.
- "API env" is a label only (`dev` or `prod`). Never write a URL, token or activation code here.
- "Commit" is the short git SHA the script prints for a clean tree.

| Build | Version | Date | Commit | API env | Notes | Outcome |
| ----- | ------- | ---- | ------ | ------- | ----- | ------- |
