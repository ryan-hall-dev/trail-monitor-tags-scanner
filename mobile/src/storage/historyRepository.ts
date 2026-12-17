// Device-only scan history. Each row is a snapshot of the shown result (incl. the emergency contact)
// so ICE can reopen from history after the roster expires. "Today" is the device's local calendar
// day, stored per row as local_day (YYYY-MM-DD) next to the UTC ISO scanned_at.
//
// Every function runs through runDatabaseOperation (see database.ts): it needs
// openEncryptedDatabase() first and rejects with DatabaseWipedError after a wipe. Never call these
// functions from inside a running runDatabaseOperation callback; that deadlocks the serial queue.
import { scanStatusAllowsPersonalData } from '../domain/scanStatusRules';
import type {
  EmergencyContact,
  HistoryEntry,
  ScanStatus,
  UnableToVerifyReason,
  VerificationSource,
} from '../domain/types';
import { runDatabaseOperation } from './database';

export interface TodayScanStats {
  totalScanCount: number;
  scanCountByStatus: Record<ScanStatus, number>;
  /** Distinct tags scanned today with a rider result (Valid/Expired/Revoked only, discovery Q23). */
  uniqueRiderCount: number;
}

interface ScanHistoryRow {
  id: string;
  scanned_at: string;
  local_day: string;
  qr_id: string;
  status: ScanStatus;
  reason: UnableToVerifyReason | null;
  source: VerificationSource | null;
  rider_name: string | null;
  club_name: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  membership_valid_until: string | null;
  roster_synced_at: string | null;
}

const ALL_SCAN_STATUSES: readonly ScanStatus[] = [
  'valid',
  'expired',
  'revoked',
  'unable_to_verify',
  'invalid_qr',
];

/** Only these statuses identify a rider; Unable to verify and Invalid QR rows never count. */
const RIDER_SCAN_STATUSES = ALL_SCAN_STATUSES.filter(scanStatusAllowsPersonalData);

/** YYYY-MM-DD of the given instant in the device's local time zone. */
function formatLocalDay(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseScannedAt(scannedAt: string): Date {
  const scannedAtDate = new Date(scannedAt);
  if (Number.isNaN(scannedAtDate.getTime())) {
    throw new Error('Scan history entry has an invalid scannedAt timestamp.');
  }
  return scannedAtDate;
}

function toEmergencyContact(
  name: string | null,
  phone: string | null,
): EmergencyContact | undefined {
  return name !== null && phone !== null ? { name, phone } : undefined;
}

function toHistoryEntry(row: ScanHistoryRow): HistoryEntry {
  return {
    id: row.id,
    scannedAt: row.scanned_at,
    qrId: row.qr_id,
    status: row.status,
    reason: row.reason ?? undefined,
    source: row.source ?? undefined,
    riderName: row.rider_name ?? undefined,
    clubName: row.club_name ?? undefined,
    emergencyContact: toEmergencyContact(row.emergency_contact_name, row.emergency_contact_phone),
    membershipValidUntil: row.membership_valid_until ?? undefined,
    rosterSyncedAt: row.roster_synced_at ?? undefined,
  };
}

/** Stores the snapshot. scannedAt is normalized to UTC ISO so rows sort by time as text. */
export async function insertScanSnapshot(entry: HistoryEntry): Promise<void> {
  const scannedAtDate = parseScannedAt(entry.scannedAt);
  return runDatabaseOperation(async (database) => {
    await database.runAsync(
      `INSERT INTO scan_history (id, scanned_at, local_day, qr_id, status, reason, source,
         rider_name, club_name, emergency_contact_name, emergency_contact_phone,
         membership_valid_until, roster_synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      entry.id,
      scannedAtDate.toISOString(),
      formatLocalDay(scannedAtDate),
      entry.qrId,
      entry.status,
      entry.reason ?? null,
      entry.source ?? null,
      entry.riderName ?? null,
      entry.clubName ?? null,
      entry.emergencyContact?.name ?? null,
      entry.emergencyContact?.phone ?? null,
      entry.membershipValidUntil ?? null,
      entry.rosterSyncedAt ?? null,
    );
  });
}

/** Today's scans, newest first. */
export function listToday(now: Date = new Date()): Promise<HistoryEntry[]> {
  return runDatabaseOperation(async (database) => {
    const rows = await database.getAllAsync<ScanHistoryRow>(
      'SELECT * FROM scan_history WHERE local_day = ? ORDER BY scanned_at DESC, rowid DESC',
      formatLocalDay(now),
    );
    return rows.map(toHistoryEntry);
  });
}

export function getById(id: string): Promise<HistoryEntry | null> {
  return runDatabaseOperation(async (database) => {
    const row = await database.getFirstAsync<ScanHistoryRow>(
      'SELECT * FROM scan_history WHERE id = ?',
      id,
    );
    return row === null ? null : toHistoryEntry(row);
  });
}

/** The most recent scan of this QR ID today, for "previously scanned today". */
export function findLatestTodayByQrId(
  qrId: string,
  now: Date = new Date(),
): Promise<HistoryEntry | null> {
  return runDatabaseOperation(async (database) => {
    const row = await database.getFirstAsync<ScanHistoryRow>(
      `SELECT * FROM scan_history WHERE local_day = ? AND qr_id = ?
       ORDER BY scanned_at DESC, rowid DESC LIMIT 1`,
      formatLocalDay(now),
      qrId,
    );
    return row === null ? null : toHistoryEntry(row);
  });
}

export function getTodayStats(now: Date = new Date()): Promise<TodayScanStats> {
  return runDatabaseOperation(async (database) => {
    const rows = await database.getAllAsync<{ status: ScanStatus; scan_count: number }>(
      'SELECT status, COUNT(*) AS scan_count FROM scan_history WHERE local_day = ? GROUP BY status',
      formatLocalDay(now),
    );
    const scanCountByStatus = Object.fromEntries(
      ALL_SCAN_STATUSES.map((status) => [status, 0]),
    ) as Record<ScanStatus, number>;
    let totalScanCount = 0;
    for (const row of rows) {
      scanCountByStatus[row.status] = row.scan_count;
      totalScanCount += row.scan_count;
    }
    const uniqueRiderRow = await database.getFirstAsync<{ unique_rider_count: number }>(
      `SELECT COUNT(DISTINCT qr_id) AS unique_rider_count FROM scan_history
       WHERE local_day = ? AND status IN (${RIDER_SCAN_STATUSES.map(() => '?').join(', ')})`,
      formatLocalDay(now),
      ...RIDER_SCAN_STATUSES,
    );
    return {
      totalScanCount,
      scanCountByStatus,
      uniqueRiderCount: uniqueRiderRow?.unique_rider_count ?? 0,
    };
  });
}

/** Midnight clear: deletes every row from a local day before the local day of startOfLocalDay. */
export function clearBefore(startOfLocalDay: Date): Promise<void> {
  return runDatabaseOperation(async (database) => {
    await database.runAsync(
      'DELETE FROM scan_history WHERE local_day < ?',
      formatLocalDay(startOfLocalDay),
    );
  });
}

export function clearAllHistory(): Promise<void> {
  return runDatabaseOperation(async (database) => {
    await database.runAsync('DELETE FROM scan_history');
  });
}
