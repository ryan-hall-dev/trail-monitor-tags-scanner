// Local roster reads for the Report a tag screen (session 2). Everything stays on the device: the
// roster is read through the repository and nothing read here is ever sent or logged.
// - useRiderSearch: roster availability plus a name search while the Find rider mode is open.
// - useRosterMatch: the roster row (name, club) for the number on the confirm step.
// Failures to read the roster are logged as a bare event (no query, no number, no error object, as
// a database error could echo bound values) and shown as "unavailable".
import { useEffect, useState } from 'react';

import type { RosterEntry } from '../../domain/types';
import { logger } from '../../logging/logger';
import {
  findByInventoryNumber,
  getRosterMeta,
  searchByRiderName,
} from '../../storage/rosterRepository';
import { normalizeInventoryNumber } from './reportTagValidation';

/** no_roster: nothing downloaded yet (or cleared). unavailable: the local read failed. */
export type RosterAvailability = 'loading' | 'ready' | 'no_roster' | 'unavailable';

export interface RiderSearchState {
  availability: RosterAvailability;
  searchQuery: string;
  updateSearchQuery: (nextQuery: string) => void;
  /** Roster rows matching the query; empty for a blank query. */
  results: readonly RosterEntry[];
  /** True once a non-blank query has been answered, so "No riders found" is not shown early. */
  hasSearched: boolean;
}

export function useRiderSearch(isFindRiderModeOpen: boolean): RiderSearchState {
  const [availability, setAvailability] = useState<RosterAvailability>('loading');
  const [searchQuery, setSearchQuery] = useState('');
  // The answer is stored with the query it answers; an answer for an older query is not shown.
  const [answeredSearch, setAnsweredSearch] = useState<{
    query: string;
    entries: readonly RosterEntry[];
  } | null>(null);
  const trimmedQuery = searchQuery.trim();

  useEffect(() => {
    if (!isFindRiderModeOpen) return;
    let isStale = false;
    getRosterMeta().then(
      (rosterMeta) => {
        if (!isStale) setAvailability(rosterMeta === null ? 'no_roster' : 'ready');
      },
      () => {
        logger.warn('report_tag.roster_read_failed');
        if (!isStale) setAvailability('unavailable');
      },
    );
    return () => {
      isStale = true;
      // Closing Find rider forgets the answer, so reopening re-checks without flashing a stale one.
      setAvailability('loading');
    };
  }, [isFindRiderModeOpen]);

  useEffect(() => {
    if (!isFindRiderModeOpen || availability !== 'ready' || trimmedQuery === '') return;
    let isStale = false;
    searchByRiderName(trimmedQuery).then(
      (matchingEntries) => {
        if (!isStale) setAnsweredSearch({ query: trimmedQuery, entries: matchingEntries });
      },
      () => {
        logger.warn('report_tag.roster_read_failed');
        if (!isStale) setAvailability('unavailable');
      },
    );
    return () => {
      isStale = true;
    };
  }, [isFindRiderModeOpen, availability, trimmedQuery]);

  const hasSearched = answeredSearch !== null && answeredSearch.query === trimmedQuery;
  return {
    availability,
    searchQuery,
    updateSearchQuery: setSearchQuery,
    results: hasSearched ? answeredSearch.entries : [],
    hasSearched,
  };
}

export type RosterMatch =
  | { status: 'checking' | 'not_in_roster' | 'unavailable' }
  | { status: 'found'; entry: RosterEntry };

/** Looks the typed number up in the roster while the confirm step is shown. */
export function useRosterMatch(
  isConfirmStepShown: boolean,
  inventoryNumberText: string,
): RosterMatch {
  const inventoryNumber = normalizeInventoryNumber(inventoryNumberText);
  // The answer is stored with the number it answers; an answer for another number is "checking".
  const [answeredMatch, setAnsweredMatch] = useState<{
    inventoryNumber: string;
    match: RosterMatch;
  } | null>(null);

  useEffect(() => {
    if (!isConfirmStepShown) return;
    let isStale = false;
    findByInventoryNumber(inventoryNumber).then(
      (matchingEntry) => {
        if (isStale) return;
        setAnsweredMatch({
          inventoryNumber,
          match:
            matchingEntry === undefined
              ? { status: 'not_in_roster' }
              : { status: 'found', entry: matchingEntry },
        });
      },
      () => {
        logger.warn('report_tag.roster_read_failed');
        if (!isStale) setAnsweredMatch({ inventoryNumber, match: { status: 'unavailable' } });
      },
    );
    return () => {
      isStale = true;
    };
  }, [isConfirmStepShown, inventoryNumber]);

  return answeredMatch?.inventoryNumber === inventoryNumber
    ? answeredMatch.match
    : { status: 'checking' };
}
