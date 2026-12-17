// The Scan screen's pipeline (plan Decisions "Scan fallback", log "Phase 4 wiring rules"):
// payload → duplicate filter (one per screen lifetime) → recordAppActivity() → verifyScan → result.
//
// - Only one scan at a time: payloads are ignored while a lookup is in flight or a result shows.
// - The duplicate filter records a payload before it is verified. When that scan gives the user
//   nothing usable (an unexpected failure, a silent drop, Unable to verify) or the user dismisses a
//   non-Valid result, the payload is allowed again so the same tag can be retried at once. A Valid
//   result keeps the 10 s duplicate window.
// - StaleScanSessionError (a wipe happened mid-scan) and RequestCancelledError: dropped silently.
// - DeviceRevokedError: wipeDevice('revoked'); the root gate then shows Access Revoked. Scanning
//   stays stopped meanwhile.
// - Anything else: logged by kind only, and a safe "Unable to verify" message is shown. Never thrown.
// - Unmounting aborts the in-flight lookup.
// In demo builds the `debug/scan` deep link (simulateScanBus) feeds this same pipeline.
import { useCallback, useEffect, useRef, useState } from 'react';

import { getSharedApiClient } from '../../api/createApiClient';
import { DeviceRevokedError, RequestCancelledError } from '../../api/errors';
import { logger } from '../../logging/logger';
import { createDuplicateScanFilter } from '../../scan/duplicateFilter';
import { StaleScanSessionError, verifyScan, type VerifiedScan } from '../../scan/verifyScan';
import { recordAppActivity } from '../../session/appLock';
import {
  getAuthenticationCredentials,
  getCurrentSessionGeneration,
  isSessionGenerationCurrent,
  wipeDevice,
} from '../../session/deviceSession';

export type ScanFlowPhase =
  | { kind: 'ready' }
  | { kind: 'verifying' }
  | { kind: 'showing_result'; verifiedScan: VerifiedScan }
  | { kind: 'device_revoked' };

export interface ScanFlow {
  scanFlowPhase: ScanFlowPhase;
  /** True after an unexpected verification failure, until the next accepted scan. */
  isVerificationFailureShown: boolean;
  /** Feed a scanned (or simulated) raw payload. Ignored unless the phase is 'ready'. */
  handleScannedPayload: (rawPayload: string) => void;
  /** Closes the result and accepts scans again. */
  resumeScanning: () => void;
}

export interface UseScanFlowOptions {
  /** Called after each scan stored in history (e.g. to refresh today's count). */
  onScanStored: () => void;
}

// Demo builds only: subscribe the pipeline to the debug deep link. The inline require keeps the
// simulate-scan path out of production bundles.
function subscribeToDemoSimulatedScans(listener: (rawPayload: string) => void): () => void {
  if (process.env.EXPO_PUBLIC_DEMO_MODE === '1') {
    type SimulateScanBusModule = typeof import('./simulateScanBus');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const simulateScanBus = require('./simulateScanBus') as SimulateScanBusModule;
    return simulateScanBus.subscribeToSimulatedScans(listener);
  }
  return () => undefined;
}

export function useScanFlow({ onScanStored }: UseScanFlowOptions): ScanFlow {
  const [duplicateScanFilter] = useState(createDuplicateScanFilter);
  const [scanFlowPhase, setScanFlowPhaseState] = useState<ScanFlowPhase>({ kind: 'ready' });
  const [isVerificationFailureShown, setIsVerificationFailureShown] = useState(false);
  // Mirrors scanFlowPhase synchronously: the camera can report several codes before the next render.
  const scanFlowPhaseRef = useRef<ScanFlowPhase>({ kind: 'ready' });
  const inFlightAbortControllerRef = useRef<AbortController | null>(null);
  // The raw payload of the scan being verified or shown; in memory only, never logged.
  const currentScanPayloadRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  const onScanStoredRef = useRef(onScanStored);

  useEffect(() => {
    onScanStoredRef.current = onScanStored;
  });

  const setScanFlowPhase = useCallback((nextScanFlowPhase: ScanFlowPhase) => {
    scanFlowPhaseRef.current = nextScanFlowPhase;
    setScanFlowPhaseState(nextScanFlowPhase);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      inFlightAbortControllerRef.current?.abort();
      inFlightAbortControllerRef.current = null;
    };
  }, []);

  const verifyScannedPayload = useCallback(
    async (rawPayload: string, signal: AbortSignal) => {
      const sessionGenerationAtScan = getCurrentSessionGeneration();
      try {
        const credentials = await getAuthenticationCredentials();
        const verifiedScan = await verifyScan({
          rawPayload,
          apiClient: getSharedApiClient(),
          credentials,
          isSessionCurrent: () => isSessionGenerationCurrent(sessionGenerationAtScan),
          signal,
        });
        if (!isMountedRef.current) return;
        if (verifiedScan.scanResult.status === 'unable_to_verify') {
          duplicateScanFilter.allowPayloadAgain(rawPayload);
        }
        setScanFlowPhase({ kind: 'showing_result', verifiedScan });
        onScanStoredRef.current();
      } catch (scanError) {
        if (scanError instanceof DeviceRevokedError) {
          logger.warn('scanner.device_revoked');
          if (isMountedRef.current) setScanFlowPhase({ kind: 'device_revoked' });
          wipeDevice('revoked').catch((wipeError: unknown) => {
            logger.error('scanner.revocation_wipe_failed', { error: wipeError });
          });
          return;
        }
        if (!isMountedRef.current) return;
        duplicateScanFilter.allowPayloadAgain(rawPayload);
        const isSilentlyDropped =
          scanError instanceof StaleScanSessionError || scanError instanceof RequestCancelledError;
        if (!isSilentlyDropped) {
          logger.error('scanner.scan_verification_failed', { error: scanError });
          setIsVerificationFailureShown(true);
        }
        setScanFlowPhase({ kind: 'ready' });
      }
    },
    [duplicateScanFilter, setScanFlowPhase],
  );

  const handleScannedPayload = useCallback(
    (rawPayload: string) => {
      if (scanFlowPhaseRef.current.kind !== 'ready') return;
      if (duplicateScanFilter.shouldIgnoreDuplicateScan(rawPayload)) return;
      // Marshals scan without touching the screen: an accepted scan restarts the idle lock.
      recordAppActivity();
      currentScanPayloadRef.current = rawPayload;
      const abortController = new AbortController();
      inFlightAbortControllerRef.current = abortController;
      setIsVerificationFailureShown(false);
      setScanFlowPhase({ kind: 'verifying' });
      void verifyScannedPayload(rawPayload, abortController.signal).finally(() => {
        if (inFlightAbortControllerRef.current === abortController) {
          inFlightAbortControllerRef.current = null;
        }
      });
    },
    [duplicateScanFilter, setScanFlowPhase, verifyScannedPayload],
  );

  const resumeScanning = useCallback(() => {
    const currentScanFlowPhase = scanFlowPhaseRef.current;
    if (currentScanFlowPhase.kind !== 'showing_result') return;
    // Expired/Revoked results keep the 10 s duplicate window on Scan next: the tag is usually still
    // in the frame. Only unable_to_verify and failures free the payload (see handleVerification).
    currentScanPayloadRef.current = null;
    setScanFlowPhase({ kind: 'ready' });
  }, [setScanFlowPhase]);

  useEffect(() => subscribeToDemoSimulatedScans(handleScannedPayload), [handleScannedPayload]);

  return { scanFlowPhase, isVerificationFailureShown, handleScannedPayload, resumeScanning };
}
