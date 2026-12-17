// In-memory duplicate filter (plan Decisions "History"): the camera reports the same QR many times a
// second, so a payload accepted less than 10 s ago is ignored. The window runs from the last
// ACCEPTED scan; ignored repeats do not extend it. Nothing is persisted.
//
// The filter is keyed on the TRIMMED RAW PAYLOAD, not the parsed QR ID, and the scan screen calls
// it before verifyScan() (verifyScan does not use it). So an invalid or non-tag QR code held in the
// frame is filtered too, instead of re-running verification and feedback many times a second.
//
// Because a payload is recorded before it is verified, the scan screen calls allowPayloadAgain()
// when that scan did not end in a usable result (verification failed, Unable to verify, or the user
// dismissed a non-Valid result), so the user can retry the same tag at once.
export const DUPLICATE_SCAN_WINDOW_MILLISECONDS = 10_000;

export interface DuplicateScanFilter {
  /**
   * True when this payload (compared after trimming whitespace) was accepted less than 10 s before
   * `now`; otherwise records it and returns false. Pass the raw scanned string.
   */
  shouldIgnoreDuplicateScan(scannedPayload: string, now?: Date): boolean;
  /** Forgets this payload (compared after trimming whitespace), so its next scan is accepted. */
  allowPayloadAgain(scannedPayload: string): void;
}

export function createDuplicateScanFilter(): DuplicateScanFilter {
  const lastAcceptedAtMillisecondsByScannedPayloadKey = new Map<string, number>();

  const forgetScansOutsideWindow = (nowMilliseconds: number) => {
    for (const [
      scannedPayloadKey,
      acceptedAtMilliseconds,
    ] of lastAcceptedAtMillisecondsByScannedPayloadKey) {
      if (nowMilliseconds - acceptedAtMilliseconds >= DUPLICATE_SCAN_WINDOW_MILLISECONDS) {
        lastAcceptedAtMillisecondsByScannedPayloadKey.delete(scannedPayloadKey);
      }
    }
  };

  return {
    shouldIgnoreDuplicateScan(scannedPayload, now = new Date()) {
      const nowMilliseconds = now.getTime();
      forgetScansOutsideWindow(nowMilliseconds);
      const scannedPayloadKey = scannedPayload.trim();
      if (lastAcceptedAtMillisecondsByScannedPayloadKey.has(scannedPayloadKey)) return true;
      lastAcceptedAtMillisecondsByScannedPayloadKey.set(scannedPayloadKey, nowMilliseconds);
      return false;
    },
    allowPayloadAgain(scannedPayload) {
      lastAcceptedAtMillisecondsByScannedPayloadKey.delete(scannedPayload.trim());
    },
  };
}
