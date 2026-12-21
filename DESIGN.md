# Trail Monitor Tags: Scanner App Design System

Source of truth for UI of the Expo/React Native iOS scanner app. Tokens feed `mobile/src/theme/` (task 4a.1). Plan: `docs/plans/scanner-app-v1.md`. Decisions: `docs/plans/scanner-app-discovery.md`.
Mockups (Codex ImageGen, approved) are in `docs/design/mockups/`. They show **layout and tone**; where they conflict with this file or the plan, this file wins.

## 1. Principles
1. Glanceable in sunlight and one-handed: the result status is readable from arm's length.
2. Colour is never the only signal: every status has colour + icon + label.
3. Privacy first: personal data only on Valid/Expired/Revoked, and hidden by the PrivacyCover when the app is backgrounded or locked.
4. Calm and quiet: one primary action per screen, no decoration that competes with the camera or result.
5. Light and dark, following the system by default with an override in Settings (Q37).

## 2. Brand
- Name in UI: **Trail Monitor Tags** (the mockups show "TrailMonitor"; use the full name from `Brand/`).
- Logos from `Brand/Logos/` (Symbol-Light/Dark, Horizontal-Light/Dark); app icon is the Summit Tag. Give logos an accessible name.
- Header: Forest band with the logo in Ivory; club name beneath (mockup style A "Modern outdoor"). Mountain/tree header illustration is optional decoration, not required for V1.
- Font: system sans (SF Pro on iOS), honouring Dynamic Type. Brand web font is Arial; SF Pro is the iOS equivalent.

## 3. Colour tokens
Palette (from `Brand/Trail-Monitor-Tags.css`): Forest `#06452D`, Mint `#86EDA4`, Ivory `#FFFCF3`, Night `#06291F`, Pine `#103D30`, White `#FFFFFF`.

| Token | Light | Dark | Use |
|---|---|---|---|
| background | `#FFFCF3` | `#06291F` | Screen canvas |
| surface | `#FFFFFF` | `#103D30` | Cards, list groups |
| headerBackground | `#06452D` | `#06452D` | Top brand band (both themes) |
| onHeader | `#FFFCF3` | `#FFFCF3` | Text/logo on header |
| textPrimary | `#06291F` | `#FFFCF3` | Body, titles |
| textSecondary | `#4A5F56` | `#B9CCC2` | Supporting text |
| accent | `#06452D` | `#86EDA4` | Primary buttons, selected tab, links, switches on |
| onAccent | `#FFFFFF` | `#06291F` | Label on accent |
| border | `#5F7F6F` | `#3E7A63` | Card outlines, dividers (non-text, ≥3:1) |
| secondaryButtonBorder | `#06452D` | `#86EDA4` | Outlined buttons |
| danger | `#B91C1C` | `#FF8A80` | Deactivate, destructive text/outline |
| scannerFrame | `#86EDA4` | `#86EDA4` | Viewfinder corners (over camera) |
| overlayScrim | `rgba(6,41,31,.6)` | `rgba(6,41,31,.8)` | Privacy cover, camera overlays |
| focusRing | `#06452D` | `#86EDA4` | Visible focus / accessibility focus |

## 4. Status colours
Each status has `fg` (icon, title, text on canvas) and `tint` (icon disc/background). Labels are fixed English strings.

| Status | Label | Icon (Ionicons / SF Symbol) | Light fg / tint | Dark fg / tint |
|---|---|---|---|---|
| valid | Valid | `checkmark` / `checkmark.circle.fill` | `#166A32` / `#D9F5DE` | `#5FE08A` / `#134B35` |
| expired | Expired | `time-outline` / `clock` | `#9A4507` / `#FDE3CC` | `#FFA94D` / `#4A3A1F` |
| revoked | Revoked | `ban-outline` / `nosign` | `#B91C1C` / `#FBD9D9` | `#FF8A80` / `#4F2A2A` |
| unable_to_verify | Unable to verify | `help-outline` / `questionmark.circle` | `#4B5563` / `#E5E7EB` | `#C4CAD3` / `#2F4A42` |
| invalid_qr | Invalid QR | `warning-outline` / `exclamationmark.triangle` | `#7A5800` / `#FBEBB0` | `#FFD84D` / `#4A4318` |

Hues are sampled from `result-statuses.png`/`history.png`; light-mode fg shades were darkened for AA (see section 9). Revoked-device and Deactivate use `danger`.

## 5. Typography
Dynamic Type enabled everywhere (`allowFontScaling`, no fixed heights on text containers; cap `maxFontSizeMultiplier` at 2 only on the header and tab bar, and at 1.5 on the Emergency title so "Emergency" never breaks inside the word).

| Token | Size/line | Weight | Use |
|---|---|---|---|
| title | 32/38 | 700 | Screen titles, rider name on the Emergency screen |
| resultTitle | 40/46 | 700 | Result status label |
| section | 20/26 | 700 | Section headings, rider name (result panel), emergency contact name and phone |
| body | 16/24 | 400 | Body |
| bodyStrong | 16/24 | 600 | Row labels, buttons |
| support | 14/20 | 400 | Secondary text, timestamps |
| overline | 12/16, caps | 700 | Contact role labels |
| stat | 32/38 | 700 | Counts (History total scans and unique riders) |

## 6. Spacing, radius, elevation
- Spacing grid 8pt: `xs 4, sm 8, md 16, lg 24, xl 32`. Screen horizontal padding 16.
- Radius: card 16, button 12, pill 999, icon disc 999.
- Elevation: none by default (outlined cards, 1pt `border`). Only the PrivacyCover/modal may use a scrim.
- Minimum touch target 44x44pt; primary controls 48pt tall (brand control min).

## 7. Components (`mobile/src/components/`, each with a test)
- **Button**: variants `primary` (accent bg, onAccent label), `secondary` (outlined), `destructive` (danger outline). 48pt min, radius 12, optional leading icon (20pt, scaled with the Dynamic Type font scale), loading and disabled states, `accessibilityRole="button"`.
- **Card**: surface, 1pt border, radius 16, padding 16. Groups rows with hairline dividers.
- **ScreenHeader**: Forest band, logo, club name (optional), safe-area aware. Screen title sits below on `background`.
- **StatusBadge**: icon disc (tint) + fg icon + label; sizes `large` (result panel, 96pt disc) and `small` (history row, 24pt). Takes `ScanStatus`; label always rendered with the icon. `accessibilityLabel` = status label.
- **ConnectivityPill**: dot + "Online"/"Offline" and "Synced HH:mm" (another day: "Synced 15 Dec HH:mm") with a sync button (manual sync). Offline uses the warning icon, not only a colour change. No Online/Offline indicator is shown while the network state is still unknown (app start), so it never claims "Online" before the OS reports it. Pill is outlined on the header (mockup scanner). Warning states (alert icon `alert-circle-outline` beside the text, in priority order): **"No offline roster"** when there is no usable (missing or expired) roster, whatever the last sync did; then **"Sync failed · HH:mm"** (day prefix when the last good sync was not today, e.g. "Sync failed · 15 Dec HH:mm"; "Sync failed" with no earlier sync) after a failed sync, kept until the next successful one. VoiceOver hears the full text (e.g. "No offline roster. Last sync failed").
- **InfoRow**: leading icon, label, trailing value/chevron/switch. 44pt min row height; whole row is the touch target. Above font scale 1.3 the value stacks under the label (full width, so words never break).
- **PrivacyCover**: full-screen opaque `background` + logo, shown on app inactive/background and while locked; hides all rider data and the camera.

## 8. Screens and mockups
Tabs: **Home**, **History**, **Settings** (plan `home-scan-flow`; the mockup label "Scanner" is not used). Tab bar: icons `home-outline`, `time-outline`, `settings-outline` with labels; selected = accent + underline. The camera is a full-screen route outside the tabs, reached from Home, so it has no tab bar.

| Screen | Mockup |
|---|---|
| Camera (light/dark; layout only, see "Camera screen") | `mockups/scanner.png` (style comparison A/B/C: `mockups/scanner-style-options.png`; **A "Modern outdoor" is approved**) |
| Result: 5 statuses | `mockups/result-statuses.png` (light only; dark uses section 4 dark tokens) |
| Emergency details | `mockups/emergency.png` |
| History + daily stats | `mockups/history.png` |
| Settings | `mockups/settings.png` |
| Activation (3 steps: code, activated + unlock, roster ready) | `mockups/activation-flow.png` |
| Lock, Access revoked | `mockups/manual-entry-lock-revoked.png` (middle and right screens only) |
| App icon / logo options | `mockups/logo-options.png` (B "Summit tag" chosen) |

### REMOVED for V1 (mockups still show them, do not build)
- **Manual tag entry**: the "Enter ID" button on Scan, the "Enter ID" button on the Invalid QR result, and the whole "Enter tag ID" screen (left screen of `manual-entry-lock-revoked.png`). The backend has no short ID (plan Scope/Out).
- **Pending-upload UI**: "2 pending" and the upload-cloud button on Scan, "Pending uploads" row in Settings, "Pending/Uploaded" text and "2 pending" in History rows. The backend stores no scans; history is local-only.
- Also not in V1: medical info, "Expires at midnight" copy tied to uploads, and the ICE "Relationship"/secondary-contact lines if the lookup API lacks them (ICE is name + phone, one contact).
- Invalid QR actions: only **Next Scan**. Unable to verify: **Sync now** (when it can help) and **Next Scan**.

### Home screen
Opening the app lands here. Top to bottom: brand header (logo, cluster name, ConnectivityPill with manual sync), one large primary **Scan** button (the only primary action on the screen), a secondary **Report a tag** button directly under it (outlined, leading icon, 48pt; it opens the Report a tag screen), and a today's scan count card (`stat` size, same count as History). Tapping Scan opens the camera screen.

### Camera screen (Q17 revised, exactly 7 elements)
Full-screen route without the tab bar. The Home button (secondary, top-left) replaces the count card and returns to Home. Club name, online/offline, last sync, scan frame, torch, manual sync, today's count. Camera fills the area under the header; frame corners use `scannerFrame`; the "Checking tag…" / failure status box sits on a solid `headerBackground` box with `onHeader` text (not a camera scrim), so it stays readable in sunlight; torch is a 44pt+ round button bottom-right of the camera; the count card is replaced by the Home button. After 8 s with no decode, a hint appears on the same solid `headerBackground` box: "Can't read the tag? It may be damaged. Ask the club." (it clears on the next decode). After 60 s idle (no decode, no touch) the app returns to Home. Camera permission denied: explanation plus **Open Settings** button. No camera (Simulator): clean placeholder.

### Result panel (full-screen over the camera screen)
Layout top to bottom: header, large StatusBadge, status label in `resultTitle` (fg colour), rider name + club (valid/expired/revoked only), one detail line (membership date on Valid; the reason line on Expired/Revoked), offline badge, **Emergency details** button, **Next Scan** primary button, **Home** secondary button.
- **Auto-return to Home**: Valid after 10 s, every other status after 30 s, with a visible countdown bar and "Returning to Home in Ns". The countdown pauses while the panel is touched and while Emergency details is open. **Next Scan** returns to the camera, **Home** returns to Home at once. With a screen reader on (VoiceOver/TalkBack) there is no auto-return and no countdown: the panel waits for a tap on **Next Scan** or **Home**. Previously scanned today shows a notice line.
- **ICE button**: shown on valid/expired/revoked only when an emergency contact exists; otherwise hidden. Never shown on unable_to_verify or invalid_qr.
- **Never show personal data** (name, club details, phone) on unable_to_verify or invalid_qr; show only the reason (e.g. "Offline roster expired", "This code is not a Trail Monitor Tags tag", **"Tag not found"** (Invalid QR, "This tag isn’t registered with the clubs on this scanner.") when the platform answers 404, or **"No active clubs"** with "This scanner has no active clubs. Ask your platform admin." when it answers 403; the device is not wiped and no offline fallback is used).
- **Reason lines** (Expired / Revoked, from the backend `reason`; the status picks the screen, the reason only the line; a missing or unknown reason gives the generic "Tag expired" / "Tag revoked"):

  | reason | screen | line |
  |---|---|---|
  | `expired` | Expired | Tag expired |
  | `not_yet_valid` | Expired | Not valid yet |
  | `rider_inactive` | Revoked | Subscription not active |
  | `rider_cancelled` | Revoked | Rider cancelled |
  | `tag_revoked` | Revoked | Tag revoked |
  | `tag_damaged` | Revoked | Tag damaged. Ask the club. |

- **Offline results** show an Offline badge (`cloud-offline-outline` icon + text) under the detail line: "Verified offline · synced HH:mm" on Valid/Expired/Revoked. An offline **Unable to verify** also shows the Offline badge, but with the roster sync time only ("Synced HH:mm"; just "Offline" when unknown), since nothing was verified. An offline unknown tag reads **"Not on the offline roster"** ("This tag may have been added since the last sync. Reconnect and sync to check again.") with **Sync now**, softer than the online "Tag not found".
- The brand header (club name, connectivity pill) stays above the panel; the panel fills the area below it, never the status bar.

### Report a tag
Root route outside the tabs (lock-gated), reached from the Home **Report a tag** button. Three states on one screen, built only from existing components (`ScreenHeader`, `Card`, `InfoRow`, `Button`); no `Alert`.
- **Form**: an inventory number field (uppercase, placeholder "TM-00000001", muted `textSecondary`; 48pt tall, 1pt `border`, `focusRing` while focused; the typed value is never wiped on error), then **Reason** as three selectable rows **Damaged / Lost / Stolen** (radio role, none preselected, the chosen row shows an accent checkmark, as the Settings Appearance rows), then a full-width primary **Continue** (48pt, disabled until the number is valid and a reason is chosen), and a ghost **Cancel** below it that leaves the screen. A validation error shows inline under the field, in `danger` text with an icon, never colour alone. Hint text: "Rider not in the roster? Let them continue and contact Trail Monitor."
- **Find rider** (form mode): a secondary **Find rider by name** button at the top of the form swaps the number field for a rider name field (placeholder "Search by name", same raw `TextInput` and `focusRing` pattern as the number field) and the label becomes **Enter number instead**. A static hint under the field: "Out of date? Sync the roster from Settings first." Results list under the Reason rows, one 48pt bordered row per rider (name, club in `support` text below; accessible label "Name, Club"). Rider rows are disabled (50% opacity) until a reason is chosen, with the note "Choose a reason to select a rider."; a rider with no tag number also stays disabled and shows "No tag number on file". Tapping a rider goes straight to Confirm (no Continue button). Empty states are announced as alerts, in `textPrimary`: "No roster downloaded on this device yet. Enter the tag number instead.", "The roster could not be read. Enter the tag number instead.", "No riders found". The "Rider not in the roster?" hint stays visible in both modes.
- **Confirm**: a Card of InfoRows showing the typed number, a **Rider** row and a **Club** row when the number matches the roster (or one **Rider** row "Not in your roster"; sending is still allowed), and the reason, then the consequence line "This revokes the tag now. The rider needs a replacement.", then a destructive **Send report** (`danger` outline) and a secondary **Back**. The consequence line is announced to VoiceOver when the step appears. While the request is pending, Send shows its loading state and is disabled.
- **Result**: centred like `CentredMessageScreen` (icon disc, title, supporting copy, one button). Success (`reported` / `already_reported`) uses the accent icon disc; every failure uses a `danger` icon disc and states what happened and what to do. Success is the only state that says the tag is blocked. Offline or timeout states say whether the report may have been received. Buttons: success has one, **Done**. A failure has a **Close** button (leaves the screen; never worded "Cancel", so it does not suggest the report was undone; ghost beside another action, secondary when alone) plus at most one action chosen by outcome: **Try again** (primary, returns to Confirm) for not sent, may have been received, rate limited and unknown failure; **Edit number** (primary, returns to the Form with number and reason kept) for invalid number and tag not found; none for tag conflict and no active clubs (Close only).
- **Spacing**: `md` between fields and rows, `lg` between the form, reason group and button; screen padding 16.
- **Accessibility**: all controls >= 48pt; Dynamic Type up to accessibility sizes reflows (rows stack, no truncated number or reason); the field has a label and the reason group a header for VoiceOver; validation errors and result messages are announced to VoiceOver when they appear; focus moves to the result title.

### Emergency screen
Title "Emergency details", rider name (`title` size) + club, primary contact card (overline "PRIMARY CONTACT", name and phone in `section` size, full-width **Call <first name>** primary button launching `tel:`), and a secondary button labelled **Back** (it returns to the result panel or to History). If the phone can't place the call, an inline notice "This device can’t place the call. Dial <number> manually." appears and is announced to VoiceOver. A missing or cleared scan shows "This scan is no longer available." Re-opening from History requires re-authentication first.

### History
Header "History / Today, this device". Stats card: total scans and **unique riders** side by side in `stat` size (one VoiceOver label, e.g. "6 scans today, 4 unique riders"), then per-status counts using small StatusBadge. Unique riders = distinct tags today among Valid/Expired/Revoked scans only (Unable to verify and Invalid QR never count; discovery Q23). "Recent scans" list: StatusBadge, name (or "Unknown tag"), status label, time, chevron to ICE (after re-auth) where permitted; rows without a chevron keep its width empty so the time column aligns. A failed re-auth shows a dismissible alert banner over the top of the list (rows do not move) reading "Couldn’t confirm it’s you. Tap the scan again to view the emergency contact.", announced to VoiceOver. Cleared at local midnight. Empty state: "No scans yet today".

### Settings
Grouped cards of InfoRows: Club and Device information; Roster (synced time, **Sync now**), Connection (Online / Offline, or a neutral "Checking…" before the network state is known); Scan sounds, Vibration, Keep screen awake (switches); Appearance as three inline selectable rows **System / Light / Dark** in the Preferences card (radio role, the chosen row is selected and shows an accent checkmark; no alert, because Android alerts hold at most three buttons); About. Bottom: **Deactivate this device** (destructive, `power-outline` icon, confirm dialog, local wipe only); a failed re-auth shows its inline message directly above the button, scrolled into view.

### Activation, Lock, Revoked
Forest header band (logo only, never a club name), centred icon disc (accent tint), title, supporting copy, one primary button. Activation code field is uppercase with a muted `textSecondary` placeholder, never wiped on error; errors show inline text with an icon. "Device activated" shows "Your club’s details download in the next step." instead of a club subtitle (the club arrives with the first sync). Lock: padlock icon (Ionicons has no Face ID glyph) + **Unlock**, and no club name (no personal data before unlock, Q7). Revoked: danger `shield-outline` icon (no slashed shield in the icon set), "Access revoked", **Enter new activation code**.

## 9. Accessibility
- WCAG AA: text 4.5:1, large text (>=24pt, or >=18.66pt bold) and icons/UI 3:1. Ratios below computed with the WCAG relative-luminance formula.
- Touch targets >= 44pt (buttons 48pt). Dynamic Type up to accessibility sizes; layouts reflow (stack, no truncation of status or name).
- VoiceOver: every control has `accessibilityLabel` and role; the result panel announces "<Status>. <Rider name>. <detail>" via one explicit accessibility announcement on appear (no live region, so it is never read twice; Valid ends with "Tap Next Scan to continue."); the countdown is announced once, not every second; decorative icons hidden when a label sits beside them; switches expose state. Inline error/notice messages and alert banners (Settings, lock/revoked screens, History re-auth, Emergency call notice) are announced when they appear or change.
- With a screen reader on, the result panel never auto-returns to Home (see "Result panel").
- Reduce Motion: no countdown animation. **Increase Contrast is not handled in V1** (the default palette already passes AA, section 9 table).

| Pair | Light | Dark |
|---|---|---|
| textPrimary on background | 15.22 | 15.22 |
| textPrimary on surface | 15.62 (Night/White) | 11.82 (Ivory/Pine) |
| textSecondary on background | 6.68 | 9.28 |
| textSecondary on surface (dark) | n/a | 7.20 |
| onAccent on accent | 11.07 (White/Forest) | 10.90 (Night/Mint) |
| accent on background (links, outline) | 10.79 | 10.90 |
| accent on surface (dark) | n/a | 8.47 |
| onHeader on headerBackground | 10.79 | 10.79 |
| danger on background | 6.31 | 6.84 |
| border on background (non-text, need 3) | 4.31 | 3.10 |
| valid fg on background / on tint | 6.52 / 5.75 | 9.31 / 6.00 |
| expired fg on background / on tint | 6.34 / 5.28 | 8.21 / 5.76 |
| revoked fg on background / on tint | 6.31 / 4.94 | 6.84 / 5.42 |
| unable_to_verify fg on background / on tint | 7.37 / 6.10 | 9.47 / 5.84 |
| invalid_qr fg on background / on tint | 6.35 / 5.46 | 11.29 / 7.20 |

Dark status fg on Pine surface: 7.23, 6.37, 5.31, 7.35, 8.76 (valid..invalid). All pass.
**Adjustments:** the first-pass light fg shades (valid `#1B7F3B`, expired `#B45309`, invalid `#8A6500`) failed 4.5:1 against their tint discs (4.36, 4.07, 4.47). They were darkened to `#166A32`, `#9A4507`, `#7A5800`. Light `border` was set to `#5F7F6F` (the mockup outline is lighter than 3:1). Status fg shades in the mockups are slightly brighter than the final tokens; use the tokens.

## 10. Motion and feedback
- Result feedback: haptic per Settings toggle, on by default and unaffected by the silent switch (success for Valid, warning for Expired/Unable/Invalid, error for Revoked); sound per Settings toggle and respects the silent switch (Q18); visual result panel always.
- Auto-return countdown: progress bar plus "Returning to Home in Ns" (10 s Valid, 30 s other statuses), paused on touch and while ICE is open, absent with a screen reader on. Camera idle timeout (60 s, back to Home) and damaged-tag hint (8 s) have no animation. Result transition: **none in V1**: the result appears instantly, with no fade or other animation.
- Tap feedback: opacity .7 on press. No other decorative motion.

## 11. Copy
- Say **"platform admin"** (lower case mid-sentence) for whoever manages devices and codes on the Trail Monitor Tags platform. Don't use "club admin", "administrator" or "Platform admin".

## 12. Do / Don't
- Do use tokens only; never hard-code hex in components.
- Do pair every status colour with its icon and label, including in History and Settings.
- Do keep Forest header in both themes; use Mint only for actions/selection in dark mode.
- Don't show name, club or phone on unable_to_verify/invalid_qr, or when the PrivacyCover is up.
- Don't build manual entry or pending-upload UI in V1.
- Don't use orange/red for anything but Expired/Revoked (and danger actions).
- Don't rely on the mockups' brand name "TrailMonitor" or their "Scanner" tab label.
