// Stale-answer races of the local roster hooks, with the repository stubbed by deferred promises.
import { act, renderHook } from '@testing-library/react-native';

import type { RosterEntry } from '../../../src/domain/types';
import { useRiderSearch, useRosterMatch } from '../../../src/features/report-tag/useRosterLookup';
import {
  findByInventoryNumber,
  getRosterMeta,
  searchByRiderName,
} from '../../../src/storage/rosterRepository';

jest.mock('../../../src/storage/rosterRepository', () => ({
  findByInventoryNumber: jest.fn(),
  getRosterMeta: jest.fn(),
  searchByRiderName: jest.fn(),
}));

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function entry(riderName: string, inventoryNumber: string): RosterEntry {
  return {
    qrIdHash: riderName.charAt(0).repeat(64),
    riderName,
    clubName: 'Club',
    tagStatus: 'valid',
    inventoryNumber,
  };
}

const ROSTER_META = {
  validUntil: '2027-01-01T00:00:00.000Z',
  syncedAt: '2026-12-20T00:00:00.000Z',
};

beforeEach(() => {
  jest.resetAllMocks();
});

describe('useRiderSearch', () => {
  it('does not show an older query answer that resolves after a newer one', async () => {
    jest.mocked(getRosterMeta).mockResolvedValue(ROSTER_META);
    const olderSearch = createDeferred<RosterEntry[]>();
    const newerSearch = createDeferred<RosterEntry[]>();
    jest
      .mocked(searchByRiderName)
      .mockReturnValueOnce(olderSearch.promise)
      .mockReturnValueOnce(newerSearch.promise);
    const { result } = await renderHook(() => useRiderSearch(true));
    await act(async () => {});
    expect(result.current.availability).toBe('ready');

    await act(async () => result.current.updateSearchQuery('al'));
    await act(async () => result.current.updateSearchQuery('alice'));
    await act(async () => newerSearch.resolve([entry('Alice', 'TM-00000001')]));
    await act(async () => olderSearch.resolve([entry('Albert', 'TM-00000002')]));

    expect(result.current.hasSearched).toBe(true);
    expect(result.current.results.map((rosterEntry) => rosterEntry.riderName)).toEqual(['Alice']);
  });

  it('shows no previous availability while the roster is re-checked on reopening', async () => {
    const secondMeta = createDeferred<typeof ROSTER_META | null>();
    jest.mocked(getRosterMeta).mockResolvedValueOnce(null).mockReturnValueOnce(secondMeta.promise);
    const { result, rerender } = await renderHook(
      ({ isOpen }: { isOpen: boolean }) => useRiderSearch(isOpen),
      { initialProps: { isOpen: true } },
    );
    await act(async () => {});
    expect(result.current.availability).toBe('no_roster');

    await rerender({ isOpen: false });
    await rerender({ isOpen: true });
    expect(result.current.availability).toBe('loading');
    await act(async () => secondMeta.resolve(ROSTER_META));
    expect(result.current.availability).toBe('ready');
  });
});

describe('useRosterMatch', () => {
  it('does not show the old number answer after the number changes mid-lookup', async () => {
    const firstLookup = createDeferred<RosterEntry | undefined>();
    const secondLookup = createDeferred<RosterEntry | undefined>();
    jest
      .mocked(findByInventoryNumber)
      .mockReturnValueOnce(firstLookup.promise)
      .mockReturnValueOnce(secondLookup.promise);
    const { result, rerender } = await renderHook(
      ({ text }: { text: string }) => useRosterMatch(true, text),
      { initialProps: { text: 'TM-00000001' } },
    );
    await rerender({ text: 'TM-00000002' });
    await act(async () => firstLookup.resolve(entry('Old Rider', 'TM-00000001')));
    expect(result.current).toEqual({ status: 'checking' });

    await act(async () => secondLookup.resolve(undefined));
    expect(result.current).toEqual({ status: 'not_in_roster' });
  });

  it('does not show a lookup answer that resolves after rewinding to the form', async () => {
    const lookup = createDeferred<RosterEntry | undefined>();
    jest.mocked(findByInventoryNumber).mockReturnValueOnce(lookup.promise);
    const { result, rerender } = await renderHook(
      ({ isConfirmShown }: { isConfirmShown: boolean }) =>
        useRosterMatch(isConfirmShown, 'TM-00000001'),
      { initialProps: { isConfirmShown: true } },
    );
    await rerender({ isConfirmShown: false });
    await act(async () => lookup.resolve(entry('Old Rider', 'TM-00000001')));
    expect(result.current).toEqual({ status: 'checking' });
  });
});
