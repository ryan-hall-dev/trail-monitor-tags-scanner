// Midnight reset of the device-only scan history (plan Decisions "History": rows are cleared at
// local midnight). History older than today is cleared on start, on every runNow() (call it when
// the app returns to the foreground, because timers do not run while iOS suspends the app) and by
// a timer at the next local midnight.
//
// The next midnight is built from local calendar fields (year, month, day + 1), never by adding
// 24 h, so it stays right across daylight-saving changes (23 h and 25 h days). A timer that fires
// a little early clears nothing and simply re-arms for the remaining milliseconds.
//
// A wiped or not-yet-opened database means there is no history to clear: those errors are
// ignored. Anything else is logged; a timer callback has no caller to reject to.
import { logger } from '../logging/logger';
import { DatabaseNotOpenError, DatabaseWipedError } from '../storage/database';
import { clearBefore } from '../storage/historyRepository';

type TimeoutHandle = ReturnType<typeof setTimeout>;

export interface MidnightResetOptions {
  now?: () => Date;
  scheduleTimeout?: (callback: () => void, delayMilliseconds: number) => TimeoutHandle;
  cancelTimeout?: (timeoutHandle: TimeoutHandle) => void;
  /** Called after each successful clear, e.g. to reload today's history and stats. */
  onHistoryCleared?: () => void;
}

export interface MidnightReset {
  /** Clears history before today and arms the midnight timer. Throws if already started. */
  start(): void;
  /** Cancels the midnight timer. */
  stop(): void;
  /** Clears history before today now and, when started, re-arms the timer. Never rejects. */
  runNow(): Promise<void>;
}

export function getStartOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function getNextLocalMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
}

export function createMidnightReset(options: MidnightResetOptions = {}): MidnightReset {
  const {
    now = () => new Date(),
    scheduleTimeout = (callback, delayMilliseconds) => setTimeout(callback, delayMilliseconds),
    cancelTimeout = (timeoutHandle) => clearTimeout(timeoutHandle),
    onHistoryCleared,
  } = options;

  let isStarted = false;
  let midnightTimeoutHandle: TimeoutHandle | null = null;

  function cancelMidnightTimer(): void {
    if (midnightTimeoutHandle === null) return;
    cancelTimeout(midnightTimeoutHandle);
    midnightTimeoutHandle = null;
  }

  function scheduleNextMidnight(): void {
    cancelMidnightTimer();
    if (!isStarted) return;
    const currentTime = now();
    const delayMilliseconds = getNextLocalMidnight(currentTime).getTime() - currentTime.getTime();
    midnightTimeoutHandle = scheduleTimeout(() => {
      midnightTimeoutHandle = null;
      void runNow();
    }, delayMilliseconds);
  }

  async function clearHistoryBeforeToday(): Promise<void> {
    try {
      await clearBefore(getStartOfLocalDay(now()));
    } catch (clearError) {
      if (clearError instanceof DatabaseWipedError || clearError instanceof DatabaseNotOpenError) {
        return;
      }
      logger.error('history.midnight_clear_failed', { error: clearError });
      return;
    }
    onHistoryCleared?.();
  }

  async function runNow(): Promise<void> {
    scheduleNextMidnight();
    await clearHistoryBeforeToday();
  }

  return {
    start() {
      if (isStarted) throw new Error('Midnight reset is already started; call stop() first.');
      isStarted = true;
      void runNow();
    },
    stop() {
      isStarted = false;
      cancelMidnightTimer();
    },
    runNow,
  };
}
