import { logger } from '../../src/logging/logger';
import { rosterResponseSchema, type RosterResponseWireBody } from '../../src/api/schemas';

const VALID_UNTIL = '2026-12-20T00:00:00+00:00';
const CLUB_NAME = 'Sample Club';
const GOOD_RIDER = {
  qr_id_hash: 'AB'.repeat(32),
  tag_status: 'valid',
  rider_name: 'Sample Rider',
  club_name: 'Sample Club',
  ice_name: 'Sample Contact',
  ice_phone: '+440000000000',
};

function rosterWireBody(riders: unknown[]): unknown {
  return { data: riders, meta: { club_name: CLUB_NAME, valid_until: VALID_UNTIL } };
}

describe('rosterResponseSchema', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('maps a valid roster to camelCase entries with lowercase hashes and logs nothing', () => {
    const wireBody: RosterResponseWireBody = {
      data: [GOOD_RIDER],
      meta: { club_name: CLUB_NAME, valid_until: VALID_UNTIL },
    };

    expect(rosterResponseSchema.parse(wireBody)).toEqual({
      validUntil: VALID_UNTIL,
      clubName: CLUB_NAME,
      entries: [
        {
          qrIdHash: 'ab'.repeat(32),
          tagStatus: 'valid',
          riderName: 'Sample Rider',
          clubName: 'Sample Club',
          emergencyContact: { name: 'Sample Contact', phone: '+440000000000' },
        },
      ],
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('accepts an empty riders list', () => {
    expect(rosterResponseSchema.parse(rosterWireBody([]))).toEqual({
      validUntil: VALID_UNTIL,
      clubName: CLUB_NAME,
      entries: [],
    });
  });

  it('drops bad rider rows, keeps the good ones and logs only the dropped count (regression)', () => {
    const badRiders = [
      { ...GOOD_RIDER, qr_id_hash: 'cd'.repeat(32), rider_name: null },
      { ...GOOD_RIDER, qr_id_hash: 'ce'.repeat(32), rider_name: '  ' },
      { ...GOOD_RIDER, qr_id_hash: 'cf'.repeat(32), club_name: null },
      { ...GOOD_RIDER, qr_id_hash: 'd0'.repeat(32), tag_status: '' },
      { ...GOOD_RIDER, qr_id_hash: 'not-a-hash' },
      null,
      'not an object',
    ];

    const rosterDownload = rosterResponseSchema.parse(rosterWireBody([GOOD_RIDER, ...badRiders]));

    expect(rosterDownload.entries.map((entry) => entry.qrIdHash)).toEqual(['ab'.repeat(32)]);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith('api.roster_invalid_rows_dropped', {
      droppedRiderCount: badRiders.length,
    });
    expect(JSON.stringify(warnSpy.mock.calls)).not.toMatch(/Sample|not-a-hash|cdcd/i);
  });

  it('fails when every rider row is bad: a changed row shape must not empty the roster', () => {
    const parsedRoster = rosterResponseSchema.safeParse(
      rosterWireBody([{ ...GOOD_RIDER, rider_name: undefined, full_name: 'Sample Rider' }]),
    );

    expect(parsedRoster.success).toBe(false);
    expect(parsedRoster.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['data']);
  });

  it.each([
    ['a missing meta', { data: [GOOD_RIDER] }],
    ['a missing valid_until', { data: [GOOD_RIDER], meta: { club_name: CLUB_NAME } }],
    [
      'a null valid_until',
      { data: [GOOD_RIDER], meta: { club_name: CLUB_NAME, valid_until: null } },
    ],
    [
      'a non-date valid_until',
      { data: [GOOD_RIDER], meta: { club_name: CLUB_NAME, valid_until: '16/12/2026' } },
    ],
    ['a missing club_name', { data: [GOOD_RIDER], meta: { valid_until: VALID_UNTIL } }],
    ['a missing data list', { meta: { club_name: CLUB_NAME, valid_until: VALID_UNTIL } }],
    [
      'a data object instead of a list',
      { data: { 0: GOOD_RIDER }, meta: { club_name: CLUB_NAME, valid_until: VALID_UNTIL } },
    ],
    [
      'the pre-verification envelope (valid_until + riders)',
      { valid_until: VALID_UNTIL, riders: [] },
    ],
    ['a null body', null],
  ])('fails on a broken envelope: %s', (_description, wireBody) => {
    expect(rosterResponseSchema.safeParse(wireBody).success).toBe(false);
  });

  it('accepts ISO meta.valid_until with Z or an offset', () => {
    for (const validUntil of [
      '2026-12-18T10:00:00+00:00',
      '2026-12-20T00:00:00Z',
      '2026-12-20T01:00:00+01:00',
    ]) {
      expect(
        rosterResponseSchema.safeParse({
          data: [GOOD_RIDER],
          meta: { club_name: CLUB_NAME, valid_until: validUntil },
        }).success,
      ).toBe(true);
    }
  });

  // A zone-less timestamp is rejected instead of guessed as UTC or local (an expired roster must
  // never stay in use). The backend sends an offset (Laravel toIso8601String()).
  it('rejects a zone-less "YYYY-MM-DD HH:mm:ss" valid_until', () => {
    expect(
      rosterResponseSchema.safeParse({
        data: [GOOD_RIDER],
        meta: { club_name: CLUB_NAME, valid_until: '2026-12-20 00:00:00' },
      }).success,
    ).toBe(false);
  });

  it('ignores the per-row tag validity dates and meta extras', () => {
    const parsedRoster = rosterResponseSchema.parse({
      data: [{ ...GOOD_RIDER, valid_from: '2026-01-01', valid_until: '2025-01-01' }],
      meta: { club_name: CLUB_NAME, valid_until: VALID_UNTIL, generated_at: 'x', count: 99 },
    });

    expect(parsedRoster.validUntil).toBe(VALID_UNTIL);
    expect(parsedRoster.entries).toHaveLength(1);
  });
});
