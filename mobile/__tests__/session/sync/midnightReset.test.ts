import type { HistoryEntry } from '../../../src/domain/types';
import {
  createMidnightReset,
  getNextLocalMidnight,
  getStartOfLocalDay,
  type MidnightResetOptions,
} from '../../../src/session/midnightReset';
import * as historyRepositoryModule from '../../../src/storage/historyRepository';
import {
  closeDatabase,
  deleteDatabaseAndKey,
  openEncryptedDatabase,
} from '../../../src/storage/database';
import { insertScanSnapshot, listToday } from '../../../src/storage/historyRepository';

type TimeoutHandle = ReturnType<typeof setTimeout>;

const HOUR_MILLISECONDS = 60 * 60_000;

// Local-time constructors build instants in Europe/London (pinned in jest.config.js). Clocks go
// forward at 01:00 on 2026-03-29 (a 23 h day) and back at 02:00 on 2026-10-25 (a 25 h day).
function localTime(month: number, day: number, hour = 0, minute = 0): Date {
  return new Date(2026, month - 1, day, hour, minute);
}

function buildHistoryEntry(id: string, scannedAt: Date): HistoryEntry {
  return { id, scannedAt: scannedAt.toISOString(), qrId: '1'.repeat(64), status: 'valid' };
}

function createControllableClock(initialTime: Date) {
  let currentTime = initialTime;
  return {
    now: () => currentTime,
    setTime: (nextTime: Date) => {
      currentTime = nextTime;
    },
  };
}

// Timers fire only when the test says so; each fire moves the clock to the timer's due time.
function createManualScheduler(clock: ReturnType<typeof createControllableClock>) {
  let nextHandle = 1;
  const pendingTimers = new Map<number, { callback: () => void; dueAt: number }>();
  return {
    scheduleTimeout: (callback: () => void, delayMilliseconds: number): TimeoutHandle => {
      const handle = nextHandle;
      nextHandle += 1;
      pendingTimers.set(handle, { callback, dueAt: clock.now().getTime() + delayMilliseconds });
      return handle as unknown as TimeoutHandle;
    },
    cancelTimeout: (handle: TimeoutHandle) => {
      pendingTimers.delete(handle as unknown as number);
    },
    pendingDueTimes: () => [...pendingTimers.values()].map((timer) => new Date(timer.dueAt)),
    fireNext: () => {
      const [handle, timer] = [...pendingTimers.entries()].sort(
        (a, b) => a[1].dueAt - b[1].dueAt,
      )[0];
      pendingTimers.delete(handle);
      clock.setTime(new Date(timer.dueAt));
      timer.callback();
    },
  };
}

function createMidnightResetForTest(
  initialTime: Date,
  overrides: Partial<MidnightResetOptions> = {},
) {
  const clock = createControllableClock(initialTime);
  const manualScheduler = createManualScheduler(clock);
  const onHistoryCleared = jest.fn();
  const midnightReset = createMidnightReset({
    now: clock.now,
    scheduleTimeout: manualScheduler.scheduleTimeout,
    cancelTimeout: manualScheduler.cancelTimeout,
    onHistoryCleared,
    ...overrides,
  });
  return { midnightReset, clock, manualScheduler, onHistoryCleared };
}

async function listHistoryIdsOn(day: Date): Promise<string[]> {
  return (await listToday(day)).map((entry) => entry.id);
}

describe('midnightReset', () => {
  describe('local midnight helpers', () => {
    it.each([
      ['an ordinary day', localTime(12, 15, 10), localTime(12, 16)],
      ['the spring-forward eve', localTime(3, 28, 12), localTime(3, 29)],
      ['the 23 h spring-forward day', localTime(3, 29, 0), localTime(3, 30)],
      ['the 25 h fall-back day', localTime(10, 25, 0, 30), localTime(10, 26)],
      ['new year', new Date(2026, 11, 31, 23, 59), new Date(2027, 0, 1)],
    ])('next local midnight on %s', (_description, currentTime, expectedMidnight) => {
      expect(getNextLocalMidnight(currentTime)).toEqual(expectedMidnight);
      expect(getNextLocalMidnight(currentTime).getHours()).toBe(0);
    });

    it('the 2026-03-29 day is 23 h and 2026-10-25 is 25 h long', () => {
      expect(localTime(3, 30).getTime() - localTime(3, 29).getTime()).toBe(23 * HOUR_MILLISECONDS);
      expect(localTime(10, 26).getTime() - localTime(10, 25).getTime()).toBe(
        25 * HOUR_MILLISECONDS,
      );
    });

    it('start of local day', () => {
      expect(getStartOfLocalDay(localTime(3, 29, 23, 59))).toEqual(localTime(3, 29));
    });
  });

  describe('with an open database', () => {
    beforeEach(async () => {
      await openEncryptedDatabase();
    });

    afterEach(async () => {
      await closeDatabase();
    });

    it('start clears history from earlier days and keeps today', async () => {
      await insertScanSnapshot(buildHistoryEntry('two-days-ago', localTime(12, 13, 9)));
      await insertScanSnapshot(buildHistoryEntry('yesterday', localTime(12, 14, 23, 59)));
      await insertScanSnapshot(buildHistoryEntry('today', localTime(12, 15, 0, 1)));
      const { midnightReset, onHistoryCleared } = createMidnightResetForTest(localTime(12, 15, 10));

      midnightReset.start();

      await expect(listHistoryIdsOn(localTime(12, 15, 12))).resolves.toEqual(['today']);
      await expect(listHistoryIdsOn(localTime(12, 14, 12))).resolves.toEqual([]);
      await expect(listHistoryIdsOn(localTime(12, 13, 12))).resolves.toEqual([]);
      expect(onHistoryCleared).toHaveBeenCalledTimes(1);
      midnightReset.stop();
    });

    it('clears yesterday at local midnight and re-arms for the next one', async () => {
      const { midnightReset, manualScheduler, onHistoryCleared } = createMidnightResetForTest(
        localTime(12, 15, 22),
      );
      midnightReset.start();
      await insertScanSnapshot(buildHistoryEntry('late-evening', localTime(12, 15, 23, 30)));
      expect(manualScheduler.pendingDueTimes()).toEqual([localTime(12, 16)]);

      manualScheduler.fireNext();

      await expect(listHistoryIdsOn(localTime(12, 15, 23, 45))).resolves.toEqual([]);
      expect(onHistoryCleared).toHaveBeenCalledTimes(2);
      expect(manualScheduler.pendingDueTimes()).toEqual([localTime(12, 17)]);
      midnightReset.stop();
      expect(manualScheduler.pendingDueTimes()).toEqual([]);
    });

    it('fires at each local midnight across the 2026-03-29 clock change', async () => {
      const { midnightReset, manualScheduler } = createMidnightResetForTest(localTime(3, 28, 12));
      midnightReset.start();
      await insertScanSnapshot(buildHistoryEntry('saturday', localTime(3, 28, 23, 50)));

      manualScheduler.fireNext();
      expect(manualScheduler.pendingDueTimes()).toEqual([localTime(3, 30)]);
      await expect(listHistoryIdsOn(localTime(3, 28, 23, 55))).resolves.toEqual([]);

      // The spring-forward day: a scan after the 01:00 → 02:00 jump is cleared at the
      // next local midnight, 23 h after the previous one.
      await insertScanSnapshot(buildHistoryEntry('sunday', localTime(3, 29, 2, 30)));
      await expect(listHistoryIdsOn(localTime(3, 29, 12))).resolves.toEqual(['sunday']);
      manualScheduler.fireNext();
      await expect(listHistoryIdsOn(localTime(3, 29, 12))).resolves.toEqual([]);
      expect(manualScheduler.pendingDueTimes()).toEqual([localTime(3, 31)]);
      midnightReset.stop();
    });

    it('a timer that fires early clears nothing and re-arms for the same midnight', async () => {
      const clock = createControllableClock(localTime(12, 15, 22));
      let capturedCallback: (() => void) | undefined;
      const scheduledDelays: number[] = [];
      const midnightReset = createMidnightReset({
        now: clock.now,
        scheduleTimeout: (callback, delayMilliseconds) => {
          capturedCallback = callback;
          scheduledDelays.push(delayMilliseconds);
          return 0 as unknown as TimeoutHandle;
        },
        cancelTimeout: () => undefined,
      });
      midnightReset.start();
      await insertScanSnapshot(buildHistoryEntry('evening', localTime(12, 15, 23)));

      clock.setTime(new Date(localTime(12, 16).getTime() - 5));
      capturedCallback?.();

      await expect(listHistoryIdsOn(localTime(12, 15, 23))).resolves.toEqual(['evening']);
      expect(scheduledDelays).toEqual([2 * HOUR_MILLISECONDS, 5]);
      midnightReset.stop();
    });

    it('runNow (on foreground) clears days missed while suspended and re-arms', async () => {
      const { midnightReset, clock, manualScheduler } = createMidnightResetForTest(
        localTime(12, 15, 22),
      );
      midnightReset.start();
      await insertScanSnapshot(buildHistoryEntry('before-suspend', localTime(12, 15, 22, 30)));

      clock.setTime(localTime(12, 17, 8));
      await midnightReset.runNow();

      await expect(listHistoryIdsOn(localTime(12, 15, 22))).resolves.toEqual([]);
      expect(manualScheduler.pendingDueTimes()).toEqual([localTime(12, 18)]);
      midnightReset.stop();
    });

    it('runNow before start clears but does not arm a timer', async () => {
      const { midnightReset, manualScheduler } = createMidnightResetForTest(localTime(12, 15, 9));

      await midnightReset.runNow();

      expect(manualScheduler.pendingDueTimes()).toEqual([]);
    });

    it('throws when started twice', () => {
      const { midnightReset } = createMidnightResetForTest(localTime(12, 15, 9));
      midnightReset.start();

      expect(() => midnightReset.start()).toThrow(/already started/);
      midnightReset.stop();
    });

    it('logs and swallows an unexpected storage failure', async () => {
      jest
        .spyOn(historyRepositoryModule, 'clearBefore')
        .mockRejectedValueOnce(new Error('disk failure'));
      const { midnightReset, onHistoryCleared } = createMidnightResetForTest(localTime(12, 15, 9));

      await expect(midnightReset.runNow()).resolves.toBeUndefined();

      expect(onHistoryCleared).not.toHaveBeenCalled();
      jest.restoreAllMocks();
    });
  });

  it('tolerates a database that is not open yet (not activated)', async () => {
    const { midnightReset, onHistoryCleared } = createMidnightResetForTest(localTime(12, 15, 9));

    await expect(midnightReset.runNow()).resolves.toBeUndefined();

    expect(onHistoryCleared).not.toHaveBeenCalled();
  });

  it('tolerates a wiped database and keeps its timer', async () => {
    await openEncryptedDatabase();
    await deleteDatabaseAndKey();
    const { midnightReset, manualScheduler, onHistoryCleared } = createMidnightResetForTest(
      localTime(12, 15, 9),
    );
    midnightReset.start();

    await expect(midnightReset.runNow()).resolves.toBeUndefined();

    expect(onHistoryCleared).not.toHaveBeenCalled();
    expect(manualScheduler.pendingDueTimes()).toEqual([localTime(12, 16)]);
    midnightReset.stop();
  });
});
