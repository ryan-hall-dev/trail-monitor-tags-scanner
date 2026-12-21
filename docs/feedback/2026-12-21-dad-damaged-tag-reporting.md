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

## Dad's reply on the wrong-tag risk (2026-12-21) and decisions

Dad's reply (paraphrased): two situations. (1) The tag is damaged, so the marshal records the inventory number and sends it as "damaged" (backend in place, not tested). (2) The rider arrives and says the tag is lost or stolen, so the inventory number is not known: the marshal would take down the rider's club, name and phone for backend processing, revoke and re-issue (not in place). He also asked whether the inventory number is then superfluous.

Claude's recommendation (sent to dad; awaiting his OK):

- Keep the inventory number as the key. It is printed under the QR and is the only unambiguous identifier. Names repeat.
- Do not send typed-in club, name and phone to the backend. It breaks the project rule "never send rider data", has no way to confirm the match, and needs new backend work plus privacy label and policy changes.
- For lost or stolen, use the downloaded roster instead: it holds inventory number, rider name and club name. The marshal searches by name, confirms the club, and the app reports the inventory number through the existing endpoint. No rider data leaves the phone. Caveat: a stale roster can miss a rider added today; the report itself is online only.
- The roster lookup also answers the wrong-tag risk above: the marshal sees the rider and club before confirming.

Proposed build order (for the planning session):

1. Step 1: report by inventory number (damaged, lost, stolen) via `POST /api/v1/tags/report-damage`, with a confirm step.
2. Step 2: "find rider" search in the roster that fills in the inventory number.

Still open with dad: his OK on the above, the error statuses for report-damage (401, 403, 404, 422, 429, nonexistent inventory number), and what a tag lookup shows after a report.

## Dad's answers (2026-12-21, second reply): decisions

Error statuses for `POST /api/v1/tags/report-damage` (from dad; not yet exercised live):

| Status | Meaning |
|---|---|
| 401 | Token missing, malformed, unknown or revoked (revoked device also carries `reason: "device_revoked"`; the app reads only the status, 401 stays the only wipe) |
| 403 | Scanner's cluster has no active clubs |
| 404 | No tag with that inventory number in the scanner's cluster (a tag in another cluster also gives 404). Body has `reason: "tag_not_found"` |
| 409 | Tag already replaced, OR already reported with a different reason. Same report again is 200 `already_reported` |
| 422 | Malformed: inventory number missing or not `TM-...`, or reason missing/unsupported |

429 was not listed by dad; treat any other status as a generic failure.

Decisions:

- **Lost/stolen goes through the roster (dad: "yup this sounds good solution").** The marshal searches the downloaded roster by name, sees the club (and another detail if names clash), the app sends only inventory number and reason. Sync first when online; if the rider is not in the roster, say the report cannot be submitted from the roster.
- **Rider not in the roster: no workaround in the app.** Do not send name or phone. Dad's manual process: marshal lets the rider continue (benefit of the doubt, no emergency contact available), writes down name, club and phone outside the app, contacts Trail Monitor, and the tag is reissued on the club's request. Possible small hint text in the app only; the app stores nothing.
- **Parked (needs backend change):** report by Club ID + Club Member Number for riders not in the roster. Not in V1 of this feature.
- The two-step order stands: step 1 report by inventory number with a confirm step; step 2 roster search.
- Needs UX in the plan: 409 "already reported with a different reason" and "already replaced" are different messages.

Still open: what a tag lookup shows after a report (revoked? which reason?).
