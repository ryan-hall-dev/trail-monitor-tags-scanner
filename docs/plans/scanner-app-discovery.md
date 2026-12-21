# Trail Monitor Tags (TMT) Scanner App: Discovery Decisions

Source: grilling session run in Codex on 2026-12-14 (Q1–Q53), recovered from Codex session history on 2026-12-15.
Status: **Discovery complete. Designs approved. No code written. Waiting on dad's API.**

## Context

- Ryan builds the **mobile front end** (React Native + Expo + TypeScript, iOS first, Android later). Dad builds the **backend**.
- Dad's product: multi-tenant SaaS for trail organisers. They send rider lists; TMT issues waterproof QR tags (PVC tag + strap). Platform Admin (us) + Club Admin (customer). Billing is manual, per registered rider per club.
- Dad's website is "Trail Monitor Tags". Our app adopts that name.

## Locked decisions

### Users and access

| #   | Decision                                                                                         |
| --- | ------------------------------------------------------------------------------------------------ |
| Q1  | Users: entrance staff, trail marshals, emergency responders                                      |
| Q2  | All authorised users have equal access; ICE details sit behind a dedicated button                |
| Q7  | **One device, one club.** Riders from another club return Unable to verify with no personal data |
| Q8  | Device registration via **single-use activation code**; device stays registered until revoked    |
| Q9  | Face ID / Touch ID / passcode on open; auto-lock after 5 min inactivity                          |

### Scanning behaviour

| #   | Decision                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Q3  | Hybrid reset: Valid auto-dismisses after 3 s; all other results stay until dismissed; opening ICE pauses the countdown                       |
| Q4  | Success shows name, club, membership expiry, green indicator, ICE button                                                                     |
| Q5  | Five statuses: Valid (green), Expired (orange), Revoked (red), Unable to verify (grey), Invalid QR (yellow). Each has colour, icon and label |
| Q6  | ICE stays accessible for expired/revoked tags if the rider can be reliably identified                                                        |
| Q12 | Online verification timeout 2 s, then fall back to the offline roster; offline results show an Offline marker and last sync time             |
| Q14 | Ignore duplicate scans within 10 s; later repeats verify normally with a "Previously scanned today" notice                                   |
| Q15 | Manual tag-ID entry fallback (no rider search)                                                                                               |
| Q18 | Sound + haptic + visual feedback, with separate toggles                                                                                      |
| Q29 | Live camera and manual entry only; no photo-library import                                                                                   |
| Q30 | Unable to verify gives a specific reason: offline unknown tag, offline roster expired, no roster, connection failed, no active clubs (403). Updated 2026-12-18: an online unknown tag (404) is now Invalid QR "Tag not found" |

### Offline and sync

| #   | Decision                                                                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q10 | Offline roster expires at midnight in the club's local time zone; cached personal data is then removed                                                                                                              |
| Q11 | Sync on launch, on reconnect, every 15 min while in use, plus manual sync                                                                                                                                           |
| Q13 | History is today's scans only (name, time, status, upload status); cleared at midnight; pending uploads stay queued                                                                                                 |
| Q21 | Backend revocation: block access, delete cached data, show Device Access Revoked, require a new activation code. Limit: an offline phone only learns of revocation on reconnect, so midnight expiry is the fallback |
| Q25 | Manual deactivation is blocked until all pending scans have uploaded                                                                                                                                                |
| Q26 | Remote revocation deletes pending scans immediately (data protection beats recovery)                                                                                                                                |

### Screens and content

| #   | Decision                                                                                                                                           |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q16 | Three tabs: Scanner (camera opens by default), History, Settings                                                                                   |
| Q17 | Scanner screen has 9 elements: club name, online/offline, last sync, scan frame, torch, manual entry, manual sync, today's count, pending uploads  |
| Q19 | ICE screen has 5 items: full name, primary contact name, relationship, phone, secondary contact. **No medical info in V1**                         |
| Q20 | ICE can be reopened from today's history after re-authentication                                                                                   |
| Q22 | Settings has 11 options: club, device info, sync status, manual sync, pending uploads, sound, vibration, keep awake, appearance, deactivate, about |
| Q23 | History tab shows daily stats: total, unique riders, count per status                                                                              |
| Q24 | History and stats are device-only; club-wide reporting is the backend's job                                                                        |

### Tech, QR and process

| #   | Decision                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Q27 | QR holds an ID only; no personal data. Dad has since moved to a **longer ID** (see open items)                                     |
| Q31 | Development-only demo mode: simulated riders, printable test QRs, all statuses, offline scenarios. Excluded from production builds |
| Q33 | React Native + Expo + TypeScript                                                                                                   |
| Q34 | Design first, with Ryan approving before any implementation. Result goes into `DESIGN.md`                                          |
| Q37 | Light and dark, follow system by default, override in Settings                                                                     |

### Design and brand (approved 2026-12-14)

- All core screens approved in light and dark: scanner, 5 results, emergency details, history, settings, activation (3 screens), manual entry, lock, revoked.
- **Q35/Q36:** Modern Outdoor direction (forest green, ivory, mint).
- **Q50:** Keep our style. Rename the app **Trail Monitor Tags** (abbreviation TMT). Dad's orange is not adopted. Orange is kept only for the Expired status.
- **Q52:** Logo is B, **Summit Tag** (permit tag with mountain silhouette).
- **Q53:** Brand package built and sent to dad as `TMT-Brand.pdf` (source in `Brand/`).

## On hold

- **Public emergency access (Q41–Q43).** A bystander scans the QR with a normal camera and calls the rider's emergency contact. Options discussed: (a) QR becomes a URL to a minimal public page, or (b) a vCard in the QR (works offline, but the number can't be changed or revoked). Ryan paused this to discuss with dad. Nothing is built or included for now.

## Open items for dad (backend)

1. Exact new QR identifier format and length.
2. Is there still a short human-readable ID printed on the tag for damaged-QR manual entry? (The manual-entry screen was designed around 6 characters.)
3. Is he happy with activation code + scanner UUID + bearer token? (Proposal sent 2026-12-14.)
4. Who can authorise and revoke scanners: Platform Admin, Club Admin, or both?
5. Endpoints needed: verify scan, roster download, offline scan upload, device activation, revocation.
6. Membership expiry date must be in the rider data.
7. Tag IDs must be random, globally unique, and never reused.
8. Public emergency access: decide the approach (see On hold).
9. Dad has said no API endpoint exists yet ("standby").

## Not yet done

- Dad's follow-up messages (mentioned in the last Codex turn, after the brand pack was sent) were not captured here.
- No architecture plan, backend-requirements doc, or implementation plan yet.
- No `DESIGN.md`, `CLAUDE.md`, or git repo in this folder.
- Approved screen mockups were generated in Codex (ImageGen). They are not in this folder. Check `~/.codex/generated_images`.

---

# Backend contract received from dad (2026-12-15)

Status: implemented by dad, who ran no automated tests and made no live API requests. **Verified from backend source 2026-12-17; live run (6.1) confirmed the success shapes 2026-12-17. Updated 2026-12-18 for the club cluster change (dad commits `df2f61c`, `d640414`): verified from source only, not yet confirmed live (plan `api-scan-results-alignment`, task 5.2).** The exact wire shapes are in "Verified wire contract" below. Base URL is environment-dependent.

## Endpoints

| Purpose     | Call                                       | Notes                                                                                                                                                                                                  |
| ----------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Activate    | `POST /api/v1/scanner/activate` (no token) | Body: `activation_code`, `device_name`, `platform` (ios/android). Returns `scanner_uuid` + `authentication_token`. Store in iOS Keychain                                                               |
| Look up tag | `POST /api/v1/tags/lookup`                 | `Authorization: Bearer <token>`, body `qr_id` (64-char hex). Returns `tag_status` (valid/revoked/expired), `rider_name`, `club_name`, `ice_name`, `ice_phone`. Only the scanner's own club is searched |
| Roster      | `GET /api/v1/scanner/roster`               | Bearer token. Returns SHA-256 hashes of QR IDs, rider + ICE details, statuses, `valid_until` (24 h ahead)                                                                                              |
| Report tag  | `POST /api/v1/tags/report-damage`          | **From dad (2026-12-21); success, repeat, 404 and 422 confirmed live 2026-12-21 (report-tag task 5.2); 401, 403 and 409 not exercised live.** `Authorization: Bearer <token>`, body `inventory_number` (`TM-...`) + `reason` (`damaged`, `lost` or `stolen`; the app never sends `missing`). Success (wrapped in `data`): `status` `reported` or `already_reported` (repeat is safe), plus `inventory_number`, `reason`, `tag_status`, `rider_status`. Revokes the tag at once; the app reads only `status` |
| Revoke      | Platform admin panel (no app endpoint)     | Backend rejects the device's next request. Reinstating needs a new code, which gives a new UUID and token                                                                                              |

### Verified wire contract (from backend source 2026-12-17; success shapes confirmed by the live run 6.1 on 2026-12-17)

Every success body is wrapped in `data`. Error bodies are Laravel JSON (`{"message": ...}`); the app never reads them, only the status.

| Call                                                                                                                 | Success                                                                                                                                                                                                                                                                                                                                                                                                                       | Errors                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/v1/scanner/activate`, body `{activation_code, device_name, platform}` (code trimmed + uppercased, 32 hex) | `201 {"data": {"scanner_uuid", "authentication_token", "token_type": "Bearer", "club_cluster": {"id", "name"}, "clubs": [{"id", "name"}]}}` (2026-12-18, from source; replaces `club_name`)                                                                                                                                                                                                                                                                                                                                 | **Only** `422` (bad format, unknown, used, revoked or expired code: ONE identical body `{"message", "errors": {"activation_code": ["This activation code is invalid, expired, or already used."]}}`, so causes cannot be told apart) and `429` (throttle 5/min/IP, `Retry-After` header). No 401/403/404/410 here: a 404 means a wrong URL |
| `GET /api/v1/scanner/roster`, Bearer                                                                                 | `200 {"data": [{"qr_id_hash", "tag_status", "rider_name", "club_name", "ice_name", "ice_phone", "valid_from", "valid_until", "result", "reason"}], "meta": {"club_cluster": {"id", "name"}, "clubs": [{"id", "name"}], "generated_at", "valid_until", "count"}}` (2026-12-18, from source; `meta.club_cluster` replaces `meta.club_name`, row `club_name` is the rider's club). `meta.valid_until` and `generated_at` are ISO 8601 with an offset (e.g. `2026-12-18T10:00:00+00:00`, now + 24 h): the roster expiry. Per-row `valid_from`/`valid_until` are the tag's own `YYYY-MM-DD` window and are ignored | middleware errors below                                                                                                                                                                                                                                                                                                                    |
| `POST /api/v1/tags/lookup`, Bearer, body `{qr_id}` (64 hex, any case)                                                | `200 {"data": {"tag_status", "result", "reason", "rider_name", "club_name", "ice_name", "ice_phone"}}` (`result`, `reason` added 2026-12-18, from source). No membership expiry                                                                                                                                                                                                                                                                                                                      | `404` `tag_not_found` = unknown tag OR a tag outside the scanner's cluster (indistinguishable; shown as Invalid QR "Tag not found"); `422` malformed `qr_id`; middleware errors below                                                                                                                                                                                              |

- `tag_status` is `valid`, `revoked` or `expired` only. A not-yet-valid tag also reports `expired`. A revoked **tag** is a normal 200 with `tag_status: "revoked"`, never an error.
- Scanner middleware (roster + lookup): `401 {"message": "Scanner authentication required." | "Scanner is not authorized."}` = missing/unknown token or revoked device (the app wipes). `403` = the scanner's cluster has no active clubs (2026-12-18; was "club inactive"). The app does **not** wipe; Unable to verify "No active clubs" ("This scanner has no active clubs. Ask your platform admin."). `429` = throttled (temporary failure; offline fallback / retry later).
- **Report tag errors (`POST /api/v1/tags/report-damage`) - from dad 2026-12-21, NOT exercised live** (the endpoint is built but untested; not yet read from his repo). The app reads only the status:
  - `401` token missing, malformed, unknown or revoked (wipe, as elsewhere)
  - `403` the scanner's cluster has no active clubs (no wipe)
  - `404` no tag with that inventory number in the scanner's cluster; a tag in another cluster also gives 404 (generic wording)
  - `409` tag already replaced, OR already reported with a different reason (one combined message; **this endpoint only**, lookup and roster still map 409 to a generic failure)
  - `422` malformed: inventory number missing or not `TM-...`, or reason missing/unsupported
  - `429` not listed by dad; any other status is a generic failure
- `reason` (2026-12-18, from source) is free text; the app knows `expired`, `not_yet_valid`, `rider_inactive`, `rider_cancelled`, `tag_revoked`, `tag_damaged`. `tag_status` still drives the screen and `reason` only the detail line; `result` is not read.
- Roster `qr_id_hash` = sha256 of the lowercase 64-hex QR text (as the app hashes).
- Roster row `inventory_number` (string, e.g. `"TM-00000001"`, the printed tag inventory number) is present on each row (2026-12-21, `ScannerRosterResource`, head 37fbec4, plus dad's written confirmation). Confirmed live 2026-12-21 (report-tag plan task 6.2): present on 4 of 4 rows, type string. The app treats it as optional: a missing or non-string value reads as absent and the row is kept. No other roster fields changed.
- Still unconfirmed (dad): error statuses not exercised live, behaviour against the live DB and RLS, and the two open questions in the plan Log of 2026-12-17.

- Activation codes: single-use, expire in 7 days, stored hashed.
- Offline matching: lowercase the scanned 64-char text, SHA-256 the text itself (do **not** hex-decode), compare with `qr_id_hash`.
- The backend stores no scans and no GPS. It only updates `last_seen_at`. The app must not send rider details, GPS or scan records.

## Conflicts with our 53 decisions

| Our decision                                                                                              | Dad's contract                                               | Impact                                                                  |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Q10 roster expires at local midnight                                                                      | Roster expires at `valid_until` (24 h)                       | Decide which rule applies                                               |
| Q27/Q15 6-char ID, manual entry                                                                           | 64-char hex QR ID; no short code mentioned                   | Manual entry screen needs rethinking                                    |
| Q4 show membership expiry                                                                                 | Not in lookup response                                       | Ask dad to add, or drop from the result card                            |
| Q19 ICE: relationship + secondary contact                                                                 | Only `ice_name` + `ice_phone`                                | Simplify the ICE screen for V1                                          |
| Q13/Q25/Q26 offline scan upload queue, pending-upload indicators, deactivation blocked by pending uploads | **No upload endpoint; backend deliberately stores no scans** | Remove the queue and all upload UI. History becomes local-only          |
| Q5 five statuses                                                                                          | Backend returns 3 (valid/revoked/expired)                    | "Invalid QR" and "Unable to verify" are decided by the app              |
| Q22 Deactivate device                                                                                     | No deactivation endpoint                                     | Local wipe only. Backend keeps the device active until an admin revokes |

## Consistent with our decisions

Activation code + UUID + token (Q8), one club per device (Q7), no personal data in the QR (Q27), revocation then new code (Q21), offline roster fallback (Q10/Q12), Keychain storage.

## New open items

1. ~~Error responses~~ Answered from source 2026-12-17, see "Verified wire contract".
2. ~~Does the lookup response include `valid_until` or any membership expiry?~~ No.
3. Reachable dev URL for a physical iPhone (Herd `.test` is Mac-only). The iOS Simulator should reach it. Production must be HTTPS.
4. Roster size and any delta-sync plans.
5. A device-deactivate endpoint, if wanted.
6. One live activation code was shared in chat on 2026-12-15 (single-use, 7-day expiry). It is deliberately not stored here. Do not burn it with manual tests. Ask for a fresh one when the app can activate.

## Dad's web platform screenshots (2026-12-15)

- Brand pack applied to the homepage: forest hero, mint Login, outlined "See how it works", Summit Tag logo, sample permit with QR.
- Admin (Filament, forest sidebar): Riders list with Import CSV, New Rider, Download CSV template, "Issue or print QR tag" per rider.
- Rider fields: club, member number, name, email, phone, ICE name, ICE phone, club registration date, **tag valid from/until**, status (active/cancelled seen), source (club_direct, staff_manual).
- Implications:
  - ICE is only name + phone (confirms the simplified emergency screen).
  - Tag "valid until" exists in his data, so membership expiry just needs adding to the API.
  - The sample permit shows only a QR and no printed short code (supports the short-code request).
  - Ask how `cancelled` maps onto the API's valid/revoked/expired.
  - The sample permit's QR can be used for testing the scanner.
