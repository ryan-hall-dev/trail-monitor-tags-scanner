// Loads today's scan history and stats for the History tab. Reloads on screen focus and after the
// midnight clear. A wiped or not-yet-open database means "no history", so it shows the empty state;
// any other storage failure shows a retryable error. Only the error kind is logged.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useMidnightResetSubscription } from '../../app-shell/AppShellProvider';
import type { HistoryEntry, ScanStatus } from '../../domain/types';
import { logger } from '../../logging/logger';
import { DatabaseNotOpenError, DatabaseWipedError } from '../../storage/database';
import { getTodayStats, listToday, type TodayScanStats } from '../../storage/historyRepository';
import { SCAN_STATUSES } from '../../theme/statusPresentation';

export type TodayHistoryState =
  | { kind: 'loading' }
  | { kind: 'loaded'; entries: HistoryEntry[]; stats: TodayScanStats }
  | { kind: 'failed' };

function buildEmptyTodayStats(): TodayScanStats {
  return {
    totalScanCount: 0,
    scanCountByStatus: Object.fromEntries(SCAN_STATUSES.map((status) => [status, 0])) as Record<
      ScanStatus,
      number
    >,
    uniqueRiderCount: 0,
  };
}

function isStorageUnavailableError(loadError: unknown): boolean {
  return loadError instanceof DatabaseWipedError || loadError instanceof DatabaseNotOpenError;
}

export function useTodayHistory(): { historyState: TodayHistoryState; retryLoad: () => void } {
  const [historyState, setHistoryState] = useState<TodayHistoryState>({ kind: 'loading' });
  // Only the newest load may update state: a slow earlier load must not overwrite a newer one, and
  // nothing updates after unmount.
  const latestLoadNumberRef = useRef(0);

  const loadTodayHistory = useCallback(async () => {
    latestLoadNumberRef.current += 1;
    const thisLoadNumber = latestLoadNumberRef.current;
    const isStillLatestLoad = () => thisLoadNumber === latestLoadNumberRef.current;
    // One "now" for both queries so the list and stats describe the same local day.
    const now = new Date();
    try {
      // Sequential on purpose: repository calls must never run inside each other.
      const entries = await listToday(now);
      const stats = await getTodayStats(now);
      if (isStillLatestLoad()) setHistoryState({ kind: 'loaded', entries, stats });
    } catch (loadError) {
      if (!isStillLatestLoad()) return;
      if (isStorageUnavailableError(loadError)) {
        setHistoryState({ kind: 'loaded', entries: [], stats: buildEmptyTodayStats() });
        return;
      }
      logger.error('history.load_failed', {
        errorKind: loadError instanceof Error ? loadError.name : typeof loadError,
      });
      setHistoryState({ kind: 'failed' });
    }
  }, []);

  useEffect(
    () => () => {
      latestLoadNumberRef.current += 1;
    },
    [],
  );

  useFocusEffect(
    useCallback(() => {
      void loadTodayHistory();
    }, [loadTodayHistory]),
  );

  useMidnightResetSubscription(() => {
    void loadTodayHistory();
  });

  const retryLoad = useCallback(() => {
    setHistoryState({ kind: 'loading' });
    void loadTodayHistory();
  }, [loadTodayHistory]);

  return { historyState, retryLoad };
}
