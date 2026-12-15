// Pure helpers for the emergency (ICE) screen's call button.

// The first extension (or dial-pause) marker: "ext", "ext.", "extension", "x", "#", ";" or ",".
// Everything from it on is dropped, so an extension can never be glued onto the main number.
const EXTENSION_MARKER_PATTERN = /ext|x|#|;|,/i;

/**
 * `tel:` URL for a stored phone number. Drops any extension first, then keeps digits and one
 * leading "+", dropping spaces, dashes, brackets and anything else. Returns null when the number
 * cannot be dialled safely: no digits remain, or a "+" appears anywhere but the start.
 */
export function buildTelephoneUrl(phoneNumber: string): string | null {
  const extensionMarkerIndex = phoneNumber.search(EXTENSION_MARKER_PATTERN);
  const numberWithoutExtension = (
    extensionMarkerIndex === -1 ? phoneNumber : phoneNumber.slice(0, extensionMarkerIndex)
  ).trim();
  const hasInternationalPrefix = numberWithoutExtension.startsWith('+');
  const numberAfterPrefix = hasInternationalPrefix
    ? numberWithoutExtension.slice(1)
    : numberWithoutExtension;
  if (numberAfterPrefix.includes('+')) return null;
  const digits = numberAfterPrefix.replace(/\D/g, '');
  if (digits.length === 0) return null;
  return `tel:${hasInternationalPrefix ? '+' : ''}${digits}`;
}

/** "Jamie" from "Jamie Morgan", for the "Call <first name>" label (DESIGN.md "Emergency screen"). */
export function getFirstName(fullName: string): string {
  const [firstName] = fullName.trim().split(/\s+/);
  return firstName === undefined || firstName === '' ? fullName : firstName;
}
