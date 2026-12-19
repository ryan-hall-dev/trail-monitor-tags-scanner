import { useCallback, useEffect, useRef, useState } from 'react';

import { useIsScreenReaderEnabled } from '../../accessibility/useIsScreenReaderEnabled';

export const CAMERA_HINT_SECONDS = 8;
export const CAMERA_IDLE_RETURN_SECONDS = 60;

interface UseCameraIdleTimersOptions {
  /** Timers run only while true; going false pauses AND resets them and hides the hint. */
  isActive: boolean;
  /** Called after CAMERA_IDLE_RETURN_SECONDS without a decode or activity. Never called with a screen reader on. */
  onIdleTimeout: () => void;
}

/**
 * Camera hint (8 s without a decode) and idle-return (60 s without a decode or activity) timers.
 * Only decodes while the phase is `ready` are seen by the caller, and duplicate-filtered repeats
 * count as decodes. notifyDecoded and notifyActivity are no-ops while inactive (the caller may
 * wire them to touches that also reach a result overlay); timers restart through `isActive`.
 * With a screen reader on the hint still shows but the idle return is off.
 */
export function useCameraIdleTimers({ isActive, onIdleTimeout }: UseCameraIdleTimersOptions) {
  const [isHintVisible, setIsHintVisible] = useState(false);
  const isScreenReaderEnabled = useIsScreenReaderEnabled();
  const isActiveRef = useRef(isActive);
  // Read through a ref so the async screen-reader answer never resets the hint timer.
  const isScreenReaderEnabledRef = useRef(isScreenReaderEnabled);
  const onIdleTimeoutRef = useRef(onIdleTimeout);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    onIdleTimeoutRef.current = onIdleTimeout;
  }, [onIdleTimeout]);

  useEffect(() => {
    isActiveRef.current = isActive;
    isScreenReaderEnabledRef.current = isScreenReaderEnabled;
  }, [isActive, isScreenReaderEnabled]);

  const clearHintTimer = useCallback(() => {
    if (hintTimerRef.current !== null) clearTimeout(hintTimerRef.current);
    hintTimerRef.current = null;
  }, []);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = null;
  }, []);

  const startHintTimer = useCallback(() => {
    clearHintTimer();
    if (!isActiveRef.current) return;
    hintTimerRef.current = setTimeout(() => setIsHintVisible(true), CAMERA_HINT_SECONDS * 1000);
  }, [clearHintTimer]);

  const startIdleTimer = useCallback(() => {
    clearIdleTimer();
    if (!isActiveRef.current || isScreenReaderEnabledRef.current) return;
    idleTimerRef.current = setTimeout(
      () => onIdleTimeoutRef.current(),
      CAMERA_IDLE_RETURN_SECONDS * 1000,
    );
  }, [clearIdleTimer]);

  useEffect(() => {
    if (!isActive) return;
    startHintTimer();
    startIdleTimer();
    return () => {
      clearHintTimer();
      clearIdleTimer();
      setIsHintVisible(false);
    };
  }, [isActive, startHintTimer, startIdleTimer, clearHintTimer, clearIdleTimer]);

  // A screen-reader toggle mid-session only re-arms (or drops) the idle timer; the hint is untouched.
  useEffect(() => {
    startIdleTimer();
  }, [isScreenReaderEnabled, startIdleTimer]);

  const notifyDecoded = useCallback(() => {
    if (!isActiveRef.current) return;
    setIsHintVisible(false);
    startHintTimer();
    startIdleTimer();
  }, [startHintTimer, startIdleTimer]);

  const notifyActivity = useCallback(() => {
    startIdleTimer();
  }, [startIdleTimer]);

  return { isHintVisible, notifyDecoded, notifyActivity };
}
