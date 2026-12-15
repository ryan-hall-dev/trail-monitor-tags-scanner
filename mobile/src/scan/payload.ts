// The QR payload rule (plan Decisions "Status mapping"): a Trail Monitor tag's QR text is exactly 64
// hex characters. Whitespace around it (a trailing newline from some scanners) is ignored; anything
// else, including whitespace inside it, makes the scan Invalid QR.
const QR_ID_PATTERN = /^[0-9a-fA-F]{64}$/;

/** The lowercase 64-hex QR ID, or null when the payload is not a Trail Monitor tag. */
export function normalizeQrPayload(rawPayload: string): string | null {
  const trimmedPayload = rawPayload.trim();
  return QR_ID_PATTERN.test(trimmedPayload) ? trimmedPayload.toLowerCase() : null;
}
