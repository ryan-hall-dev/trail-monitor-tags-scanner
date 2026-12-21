// The offline roster: one row per tag, keyed by the SHA-256 hex of the QR ID, plus a single meta row
// saying until when the roster may be used.
//
// Every function runs through runDatabaseOperation (see database.ts): it needs
// openEncryptedDatabase() first and rejects with DatabaseWipedError after a wipe. Never call these
// functions from inside a running runDatabaseOperation callback; that deadlocks the serial queue.
import type { EmergencyContact, RosterEntry } from '../domain/types';
import { logger } from '../logging/logger';
import { runDatabaseOperation } from './database';

export interface RosterMeta {
  validUntil: string;
  syncedAt: string;
  /** The scanner's club cluster name (the column and field keep the name `club_name`/`clubName`). */
  clubName?: string;
}

interface RosterEntryRow {
  qr_id_hash: string;
  rider_name: string;
  club_name: string;
  tag_status: string;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  membership_valid_until: string | null;
  reason: string | null;
  inventory_number: string | null;
}

interface RosterMetaRow {
  valid_until: string;
  synced_at: string;
  club_name: string | null;
}

const ROSTER_META_ROW_ID = 1;
export const DEFAULT_RIDER_NAME_SEARCH_LIMIT = 20;
const LIKE_ESCAPE_CHARACTER = '\\';

function toEmergencyContact(
  name: string | null,
  phone: string | null,
): EmergencyContact | undefined {
  return name !== null && phone !== null ? { name, phone } : undefined;
}

function toRosterEntry(row: RosterEntryRow): RosterEntry {
  return {
    qrIdHash: row.qr_id_hash,
    riderName: row.rider_name,
    clubName: row.club_name,
    tagStatus: row.tag_status,
    inventoryNumber: row.inventory_number ?? undefined,
    emergencyContact: toEmergencyContact(row.emergency_contact_name, row.emergency_contact_phone),
    membershipValidUntil: row.membership_valid_until ?? undefined,
    reason: row.reason ?? undefined,
  };
}

/** Swaps the whole roster and its meta in one transaction: on any failure the old roster stays. */
export function replaceRoster(entries: readonly RosterEntry[], meta: RosterMeta): Promise<void> {
  return runDatabaseOperation(async (database) => {
    await database.withTransactionAsync(async () => {
      await database.runAsync('DELETE FROM roster_entries');
      await database.runAsync('DELETE FROM roster_meta');
      // One prepared statement for every entry: rosters can hold thousands of rows.
      const insertRosterEntryStatement = await database.prepareAsync(
        `INSERT INTO roster_entries (qr_id_hash, rider_name, club_name, tag_status,
           emergency_contact_name, emergency_contact_phone, membership_valid_until, reason, inventory_number)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      try {
        for (const entry of entries) {
          await insertRosterEntryStatement.executeAsync(
            entry.qrIdHash,
            entry.riderName,
            entry.clubName,
            entry.tagStatus,
            entry.emergencyContact?.name ?? null,
            entry.emergencyContact?.phone ?? null,
            entry.membershipValidUntil ?? null,
            entry.reason ?? null,
            entry.inventoryNumber ?? null,
          );
        }
      } finally {
        await insertRosterEntryStatement.finalizeAsync();
      }
      await database.runAsync(
        'INSERT INTO roster_meta (id, valid_until, synced_at, club_name) VALUES (?, ?, ?, ?)',
        ROSTER_META_ROW_ID,
        meta.validUntil,
        meta.syncedAt,
        meta.clubName ?? null,
      );
    });
    logger.info('storage.roster_replaced', { entryCount: entries.length });
  });
}

export function findByHash(qrIdHash: string): Promise<RosterEntry | null> {
  return runDatabaseOperation(async (database) => {
    const row = await database.getFirstAsync<RosterEntryRow>(
      'SELECT * FROM roster_entries WHERE qr_id_hash = ?',
      qrIdHash,
    );
    return row === null ? null : toRosterEntry(row);
  });
}

/**
 * Exact, fully case-insensitive match on the printed number (trimmed). Undefined when none. The
 * plain index on the column is not used for NOCASE (the roster is small, so a scan is fine).
 */
export function findByInventoryNumber(
  typedInventoryNumber: string,
): Promise<RosterEntry | undefined> {
  const inventoryNumber = typedInventoryNumber.trim();
  return runDatabaseOperation(async (database) => {
    if (inventoryNumber === '') return undefined;
    const row = await database.getFirstAsync<RosterEntryRow>(
      'SELECT * FROM roster_entries WHERE inventory_number = ? COLLATE NOCASE',
      inventoryNumber,
    );
    return row === null ? undefined : toRosterEntry(row);
  });
}

function escapeLikeWildcards(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `${LIKE_ESCAPE_CHARACTER}${character}`);
}

/**
 * Case-insensitive (SQLite LIKE: ASCII letters only) substring match on the rider name, ordered by
 * name then club. A blank query returns []. The query is bound as a parameter, never concatenated.
 */
export function searchByRiderName(
  query: string,
  limit: number = DEFAULT_RIDER_NAME_SEARCH_LIMIT,
): Promise<RosterEntry[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`Search limit must be a positive integer, got ${limit}.`);
  }
  const trimmedQuery = query.trim();
  if (trimmedQuery === '') return Promise.resolve([]);
  const likePattern = `%${escapeLikeWildcards(trimmedQuery)}%`;
  return runDatabaseOperation(async (database) => {
    const rows = await database.getAllAsync<RosterEntryRow>(
      `SELECT * FROM roster_entries WHERE rider_name LIKE ? ESCAPE '${LIKE_ESCAPE_CHARACTER}'
       ORDER BY rider_name COLLATE NOCASE, club_name COLLATE NOCASE, qr_id_hash LIMIT ?`,
      likePattern,
      limit,
    );
    return rows.map(toRosterEntry);
  });
}

/** Null when no roster has been synced (or it was cleared). */
export function getRosterMeta(): Promise<RosterMeta | null> {
  return runDatabaseOperation(async (database) => {
    const row = await database.getFirstAsync<RosterMetaRow>(
      'SELECT valid_until, synced_at, club_name FROM roster_meta WHERE id = ?',
      ROSTER_META_ROW_ID,
    );
    if (row === null) return null;
    return {
      validUntil: row.valid_until,
      syncedAt: row.synced_at,
      clubName: row.club_name ?? undefined,
    };
  });
}

export function clearRoster(): Promise<void> {
  return runDatabaseOperation(async (database) => {
    await database.withTransactionAsync(async () => {
      await database.runAsync('DELETE FROM roster_entries');
      await database.runAsync('DELETE FROM roster_meta');
    });
  });
}
