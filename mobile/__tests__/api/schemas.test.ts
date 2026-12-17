import { logger } from '../../src/logging/logger';
import { rosterResponseSchema, type RosterResponseWireBody } from '../../src/api/schemas';

const VALID_UNTIL = '2026-12-20T00:00:00Z';
const GOOD_RIDER = {
  qr_id_hash: 'AB'.repeat(32),
  tag_status: 'valid',
  rider_name: 'Sample Rider',
  club_name: 'Sample Club',
  ice_name: 'Sample Contact',
  ice_phone: '+440000000000',
};

function rosterWireBody(riders: unknown[]): unknown {
  return { valid_until: VALID_UNTIL, riders };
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
    const wireBody: RosterResponseWireBody = { valid_until: VALID_UNTIL, riders: [GOOD_RIDER] };

    expect(rosterResponseSchema.parse(wireBody)).toEqual({
      validUntil: VALID_UNTIL,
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
    expect(parsedRoster.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['riders']);
  });

  it.each([
    ['a missing valid_until', { riders: [GOOD_RIDER] }],
    ['a null valid_until', { valid_until: null, riders: [GOOD_RIDER] }],
    ['a non-date valid_until', { valid_until: '16/12/2026', riders: [GOOD_RIDER] }],
    ['a missing riders list', { valid_until: VALID_UNTIL }],
    ['a riders object instead of a list', { valid_until: VALID_UNTIL, riders: { 0: GOOD_RIDER } }],
    ['a null body', null],
  ])('fails on a broken envelope: %s', (_description, wireBody) => {
    expect(rosterResponseSchema.safeParse(wireBody).success).toBe(false);
  });

  it('accepts ISO valid_until with Z or an offset', () => {
    for (const validUntil of [
      '2026-12-20T00:00:00Z',
      '2026-12-20T00:00:00.000000Z',
      '2026-12-20T01:00:00+01:00',
    ]) {
      expect(
        rosterResponseSchema.safeParse({ valid_until: validUntil, riders: [GOOD_RIDER] }).success,
      ).toBe(true);
    }
  });

  // Documents current behaviour (ASSUMED in schemas.ts): a Laravel default timestamp has no zone,
  // so it is rejected instead of guessed as UTC or local. Change only once task 6.1 confirms it.
  it('rejects a zone-less Laravel "YYYY-MM-DD HH:mm:ss" valid_until (ASSUMED, ISO only)', () => {
    expect(
      rosterResponseSchema.safeParse({ valid_until: '2026-12-20 00:00:00', riders: [GOOD_RIDER] })
        .success,
    ).toBe(false);
  });
});
