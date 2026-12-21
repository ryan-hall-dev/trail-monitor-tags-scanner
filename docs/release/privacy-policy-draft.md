# Privacy Policy for the Trail Monitor Tags Scanner app (DRAFT)

> **DRAFT for the platform owner's legal review. This is not legal advice.** It has not been reviewed by a lawyer. The platform owner must check it against the real backend behaviour, applicable law (for example POPIA, GDPR) and their own practices before publishing. Replace every placeholder in angle brackets.

Effective date: `<effective date>`
Responsible party: `<platform owner legal name>` ("we")
Contact: `<privacy contact email>`

## What this app is

The Trail Monitor Tags Scanner is used by marshals, entrance staff and responders at events. They scan a rider's QR tag to check it is valid and, if needed, to reach the rider's emergency contact. It is for activated scanners only. It is not for the general public.

## What the app sends to us

- **Activation code** (once, when the scanner is activated).
- **Device model name and platform** (for example "iPhone 16", "iOS"). We do not send the name you gave your phone.
- **Scanned QR text**, when you scan a tag while online, so the platform can look the tag up.
- **When you report a tag as damaged, lost or stolen:** the tag's printed inventory number and the reason you pick. The platform then blocks that tag and arranges a replacement. No rider name or other rider details are sent.
- **An authentication token**, with each request, so the platform knows the scanner is activated.

The platform sends back: an identifier for the scanner (issued at activation, stored on the device and not sent back to the platform by the app), the club name, and for a scanned tag, the rider's name, club, tag status and emergency contact details. For offline use it also sends the day's roster.

## What the app stores on your device

- An **encrypted roster** of tags and the related rider details, so scanning works with no signal.
- **Today's scan history**, so you can review recent scans. Each entry keeps a snapshot of the result shown, including the rider's emergency contact, in the encrypted database.
- **Keys and the sign-in token**, kept in the iPhone Keychain (this device only, available when the phone is unlocked). The database is encrypted with a random key.
- Simple settings that contain no personal data.

Scan history (including its stored result snapshots) is cleared at local midnight. The encrypted roster is kept until it expires (the platform sets its expiry time; the app removes an expired roster at its next roster refresh and will not use it to verify scans) or until it is replaced by a newer roster. Everything, including the roster, history, token and keys, is deleted when the scanner is deactivated or the platform revokes it, or when you remove the app (some Keychain items may persist after uninstall and are cleared on the next install).

## What the app never sends

- **Your location (GPS).** The app does not use or send it.
- **Your scan history.** It stays on the device and is not uploaded.
- Any rider data from your device back to the platform. A tag report contains only the printed inventory number and the reason, not who the rider is.

## Camera and Face ID

The camera is used only to read QR tags. Face ID (or your passcode) unlocks the app. Camera images and biometric data are not stored or sent by the app.

## Analytics, advertising and tracking

None. The app has no analytics, advertising or tracking tools, and does not track you across other apps or websites.

## Retention

- On the device: as described above (history cleared at local midnight; roster kept until it expires or is replaced; everything deleted on deactivation or revocation).
- On the platform: `<how long the platform keeps activation, device and rider records, and any request logs>` (platform owner to complete).

## Your rights

You can ask what we hold about you, ask for correction or deletion, or complain to your regulator, as provided by law. Contact us at `<privacy contact email>`. Riders should also contact their club. `<platform owner to adapt to applicable law>`

## Changes

We will update this page and the effective date if this policy changes.
