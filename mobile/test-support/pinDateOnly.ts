// Fakes only Date (timers, microtasks and animation frames stay real), so screens that word times
// relative to "today" render deterministically without stalling async rendering.
const NON_DATE_TIMER_APIS = [
  'hrtime',
  'nextTick',
  'performance',
  'queueMicrotask',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'cancelIdleCallback',
  'setImmediate',
  'clearImmediate',
  'setInterval',
  'clearInterval',
  'setTimeout',
  'clearTimeout',
] as const;

/** Pins Date to `pinnedNow`. Pair with `jest.useRealTimers()` in afterEach. */
export function pinDateOnly(pinnedNow: Date): void {
  jest.useFakeTimers({ now: pinnedNow, doNotFake: [...NON_DATE_TIMER_APIS] });
}
