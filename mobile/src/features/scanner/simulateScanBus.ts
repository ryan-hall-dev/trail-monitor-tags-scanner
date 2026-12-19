// DEMO ONLY: the in-process hand-off from the `debug/scan` deep link (app/+native-intent.tsx) to
// the mounted camera screen (`/scan`), which feeds each payload into the same pipeline as a camera
// scan. Reach this module only through an inline require gated on
// `process.env.EXPO_PUBLIC_DEMO_MODE === '1'`, so production bundles never contain a simulate-scan
// path.

export type SimulatedScanListener = (rawPayload: string) => void;

const simulatedScanListeners = new Set<SimulatedScanListener>();

/** Registers the camera screen's handler. Returns the unsubscribe function. */
export function subscribeToSimulatedScans(listener: SimulatedScanListener): () => void {
  simulatedScanListeners.add(listener);
  return () => {
    simulatedScanListeners.delete(listener);
  };
}

/** Delivers a payload to every subscriber. False when no camera screen is mounted to receive it (nothing is queued). */
export function emitSimulatedScan(rawPayload: string): boolean {
  if (simulatedScanListeners.size === 0) return false;
  for (const listener of [...simulatedScanListeners]) listener(rawPayload);
  return true;
}
