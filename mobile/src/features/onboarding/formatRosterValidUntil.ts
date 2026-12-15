import { formatLocalHoursMinutes } from '../../components/ConnectivityPill';

function isSameLocalDay(firstDate: Date, secondDate: Date): boolean {
  return (
    firstDate.getFullYear() === secondDate.getFullYear() &&
    firstDate.getMonth() === secondDate.getMonth() &&
    firstDate.getDate() === secondDate.getDate()
  );
}

const DAY_AND_MONTH_FORMAT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

/**
 * When the offline roster stops being used, in local time: "HH:mm" today, otherwise
 * "17 Dec, HH:mm". Throws on an unparseable value (it comes from our own store).
 */
export function formatRosterValidUntil(rosterValidUntil: string, now: Date = new Date()): string {
  const validUntilDate = new Date(rosterValidUntil);
  const hoursMinutes = formatLocalHoursMinutes(rosterValidUntil);
  if (isSameLocalDay(validUntilDate, now)) return hoursMinutes;
  return `${DAY_AND_MONTH_FORMAT.format(validUntilDate)}, ${hoursMinutes}`;
}
