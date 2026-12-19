// Today's scan count for Home's stat card (from history, device-only). Reloaded on mount, after the
// midnight clear and whenever the caller invokes the returned refresh (Home does so on every focus gain).
import { useCallback, useEffect, useRef, useState } from 'react';

import { useMidnightResetSubscription } from '../../app-shell/AppShellProvider';
import { logger } from '../../logging/logger';
import { getTodayStats } from '../../storage/historyRepository';

export interface TodayScanCount {
  /** Undefined until the first load finishes (or when it failed). */
  todayScanCount: number | undefined;
  refreshTodayScanCount: () => void;
}

export function useTodayScanCount(): TodayScanCount {
  const [todayScanCount, setTodayScanCount] = useState<number | undefined>(undefined);
  const isMountedRef = useRef(true);

  const refreshTodayScanCount = useCallback(() => {
    getTodayStats()
      .then((todayStats) => {
        if (isMountedRef.current) setTodayScanCount(todayStats.totalScanCount);
      })
      .catch((statsError: unknown) => {
        logger.warn('scanner.today_stats_failed', { error: statsError });
      });
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    refreshTodayScanCount();
    return () => {
      isMountedRef.current = false;
    };
  }, [refreshTodayScanCount]);

  useMidnightResetSubscription(refreshTodayScanCount);

  return { todayScanCount, refreshTodayScanCount };
}
