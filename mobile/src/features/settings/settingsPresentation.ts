// Pure text helpers for the Settings screen (kept apart from the UI so they are easy to test).
import { formatLocalHoursMinutes } from '../../components/ConnectivityPill';
import type { ThemePreference } from '../../storage/settingsStorage';

/** Characters of the scanner UUID shown in Settings; enough to tell devices apart for support. */
export const SHORT_SCANNER_UUID_LENGTH = 8;

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const THEME_PREFERENCE_LABELS: Readonly<Record<ThemePreference, string>> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

export function shortenScannerUuid(scannerUuid: string | undefined): string {
  return scannerUuid === undefined ? 'Unknown' : scannerUuid.slice(0, SHORT_SCANNER_UUID_LENGTH);
}

function isSameLocalDay(firstDate: Date, secondDate: Date): boolean {
  return (
    firstDate.getFullYear() === secondDate.getFullYear() &&
    firstDate.getMonth() === secondDate.getMonth() &&
    firstDate.getDate() === secondDate.getDate()
  );
}

/** "Today 23:59", "Tomorrow 00:00", else "18 Dec 06:00" (local time). */
export function describeRosterValidUntil(
  rosterValidUntil: string | undefined,
  now: Date = new Date(),
): string {
  if (rosterValidUntil === undefined) return 'No roster';
  const validUntilDate = new Date(rosterValidUntil);
  const hoursMinutes = formatLocalHoursMinutes(rosterValidUntil);
  if (isSameLocalDay(validUntilDate, now)) return `Today ${hoursMinutes}`;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (isSameLocalDay(validUntilDate, tomorrow)) return `Tomorrow ${hoursMinutes}`;
  const monthName = SHORT_MONTH_NAMES[validUntilDate.getMonth()];
  return `${validUntilDate.getDate()} ${monthName} ${hoursMinutes}`;
}

/** Friendly text for rosterSyncStatus.lastErrorKind (an error class name, never a message). */
export function describeSyncError(lastErrorKind: string | undefined): string {
  switch (lastErrorKind) {
    case 'NetworkError':
      return 'Couldn’t reach Trail Monitor Tags. Check the connection and try again.';
    case 'ContractError':
      return 'The server sent an unexpected reply. Try again later.';
    default:
      return 'Sync didn’t finish. Try again.';
  }
}

/** "1.0.0 (12)", or "1.0.0" when the build number is unknown. */
export function describeAppVersion(
  appVersion: string | undefined,
  buildNumber: string | null | undefined,
): string {
  const versionText = appVersion ?? 'Unknown';
  return buildNumber ? `${versionText} (${buildNumber})` : versionText;
}
