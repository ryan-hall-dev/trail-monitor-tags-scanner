# Dad: report a damaged, lost or stolen tag from the app (2026-12-21)

Source: two messages from dad. The backend side is described as built; NOT yet verified live and NOT yet read from his repo by us.

## Dad's proposed flow (message 1)

1. The marshal selects **Report damaged tag** and enters the printed inventory number.
2. The app sends it over the authenticated scanner connection to the backend.
3. The backend verifies the scanner is active and that the tag belongs to a club in the scanner's cluster. The inventory number only identifies the tag; it is not a credential.
4. The backend immediately marks the tag unusable, records which scanner reported it and when, and adds a replacement task to the Platform dashboard.
5. Platform staff issue a replacement with a new QR token and inventory number, linked to the old tag.

Inventory numbers are unique across the whole platform. If the app is offline it must say the report was not sent (it cannot confirm the tag was blocked until the backend receives it).

## API contract (message 2)

`POST /api/v1/tags/report-damage`, HTTPS, `Authorization: Bearer <scanner-token>`, `Content-Type: application/json`.

Request: `{ "inventory_number": "TM-00000001", "reason": "damaged" }`. Accepted reasons: `damaged`, `lost`, `missing`, `stolen` (`missing` is stored and returned as `lost`).

- An accepted report immediately revokes the old QR credential, records the reporting scanner and time, and sets the rider status to `tag_damaged`, `tag_lost` or `tag_stolen`.
- Repeating a report for an already reported tag is safe and returns `already_reported`.
- A tag revoked by an earlier replacement returns `409`.
- Success response (wrapped in `data`): `status: "reported"`, `inventory_number`, `reason` (e.g. `tag_damaged`), `tag_status: "revoked"`, `rider_status`.
- Needs a live connection; offline scanners cannot report. Disconnected devices may keep a previously downloaded roster until they sync or it expires.
- Status codes other than 409 (401, 403, 404, 422, 429) are not listed: read dad's backend repo.

## Notes from Claude (for planning)

- New app feature (new screen, new API call, new error mapping, new privacy facts): needs a plan, not a quick change.
- Risk to design for: a typo in the inventory number revokes someone else's valid tag, and the response shows no rider or club to confirm against. Ask dad whether the backend can return a club name or similar for a confirm step (or a preview call), and design a clear "are you sure" screen.
- Offline: the revoked tag may still scan as Valid on devices holding an older roster until they sync. State this plainly in the app and docs.
- Privacy/rules: this sends an inventory number and a reason (no rider data, GPS or scan records). Update the project rule "Never send rider data, GPS or scan records" wording if needed, plus the privacy label and policy drafts in `docs/release/`.
- Related: the damaged-QR hint on the camera screen (plan `home-scan-flow`) could link to this flow.
- Not yet decided: where the entry point lives (Settings, Home, or the Invalid result screen), which reasons are shown, whether history records the report (history is device-only).
