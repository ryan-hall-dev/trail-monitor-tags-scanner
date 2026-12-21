import { logger } from '../../src/logging/logger';
import {
  activateResponseSchema,
  lookupResponseSchema,
  reportTagResponseSchema,
  rosterResponseSchema,
  type RosterResponseWireBody,
} from '../../src/api/schemas';

const VALID_UNTIL = '2026-12-20T00:00:00+00:00';
const CLUB_NAME = 'Sample Club';
const CLUSTER_META = { club_cluster: { id: 1, name: CLUB_NAME }, valid_until: VALID_UNTIL };
const GOOD_RIDER = {
  qr_id_hash: 'AB'.repeat(32),
  tag_status: 'valid',
  rider_name: 'Sample Rider',
  club_name: 'Sample Club',
  ice_name: 'Sample Contact',
  ice_phone: '+440000000000',
};

function rosterWireBody(riders: unknown[]): unknown {
  return { data: riders, meta: CLUSTER_META };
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
      meta: CLUSTER_META,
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

  it('maps inventory_number to inventoryNumber, and reads absent, null or odd-typed as absent', () => {
    const download = rosterResponseSchema.parse(
      rosterWireBody([
        { ...GOOD_RIDER, inventory_number: 'TM-00000001' },
        { ...GOOD_RIDER, qr_id_hash: 'cd'.repeat(32) },
        { ...GOOD_RIDER, qr_id_hash: 'ef'.repeat(32), inventory_number: null },
        { ...GOOD_RIDER, qr_id_hash: '12'.repeat(32), inventory_number: 42 },
      ]),
    );

    expect(download.entries.map((entry) => entry.inventoryNumber)).toEqual([
      'TM-00000001',
      undefined,
      undefined,
      undefined,
    ]);
    expect(download.entries).toHaveLength(4);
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
    ['a missing valid_until', { data: [GOOD_RIDER], meta: { club_cluster: { name: CLUB_NAME } } }],
    ['a null valid_until', { data: [GOOD_RIDER], meta: { ...CLUSTER_META, valid_until: null } }],
    [
      'a non-date valid_until',
      { data: [GOOD_RIDER], meta: { ...CLUSTER_META, valid_until: '16/12/2026' } },
    ],
    ['a missing club_cluster', { data: [GOOD_RIDER], meta: { valid_until: VALID_UNTIL } }],
    [
      'the old meta.club_name instead of club_cluster',
      { data: [GOOD_RIDER], meta: { club_name: CLUB_NAME, valid_until: VALID_UNTIL } },
    ],
    [
      'a null club_cluster',
      { data: [GOOD_RIDER], meta: { club_cluster: null, valid_until: VALID_UNTIL } },
    ],
    [
      'a blank club_cluster name',
      { data: [GOOD_RIDER], meta: { club_cluster: { name: ' ' }, valid_until: VALID_UNTIL } },
    ],
    ['a missing data list', { meta: CLUSTER_META }],
    ['a data object instead of a list', { data: { 0: GOOD_RIDER }, meta: CLUSTER_META }],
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
          meta: { ...CLUSTER_META, valid_until: validUntil },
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
        meta: { ...CLUSTER_META, valid_until: '2026-12-20 00:00:00' },
      }).success,
    ).toBe(false);
  });

  it('ignores the per-row tag validity dates and meta extras', () => {
    const parsedRoster = rosterResponseSchema.parse({
      data: [{ ...GOOD_RIDER, valid_from: '2026-01-01', valid_until: '2025-01-01' }],
      meta: { ...CLUSTER_META, clubs: [{ id: 2, name: 'Other' }], generated_at: 'x', count: 99 },
    });

    expect(parsedRoster.validUntil).toBe(VALID_UNTIL);
    expect(parsedRoster.entries).toHaveLength(1);
  });
});

describe('roster reason', () => {
  it('carries a reason string through and leaves it off when null or missing', () => {
    const parsedRoster = rosterResponseSchema.parse(
      rosterWireBody([
        { ...GOOD_RIDER, tag_status: 'revoked', result: 'invalid', reason: 'rider_inactive' },
        { ...GOOD_RIDER, qr_id_hash: 'cd'.repeat(32), reason: null },
        { ...GOOD_RIDER, qr_id_hash: 'ce'.repeat(32) },
      ]),
    );

    expect(parsedRoster.entries.map((entry) => entry.reason)).toEqual([
      'rider_inactive',
      undefined,
      undefined,
    ]);
    expect('reason' in parsedRoster.entries[1]).toBe(false);
  });

  it('keeps a row whose reason is an unknown string', () => {
    const parsedRoster = rosterResponseSchema.parse(
      rosterWireBody([{ ...GOOD_RIDER, tag_status: 'revoked', reason: 'brand_new_reason' }]),
    );

    expect(parsedRoster.entries).toHaveLength(1);
    expect(parsedRoster.entries[0].reason).toBe('brand_new_reason');
  });

  it('keeps rows whose reason is a number or an object, with the reason absent', () => {
    const parsedRoster = rosterResponseSchema.parse(
      rosterWireBody([
        { ...GOOD_RIDER, reason: 5 },
        { ...GOOD_RIDER, qr_id_hash: 'cd'.repeat(32), reason: {} },
      ]),
    );

    expect(parsedRoster.entries).toHaveLength(2);
    expect(parsedRoster.entries[0]).not.toHaveProperty('reason');
    expect(parsedRoster.entries[1]).not.toHaveProperty('reason');
  });
});

describe('lookupResponseSchema reason', () => {
  const riderData = {
    tag_status: 'expired',
    rider_name: 'Sample Rider',
    club_name: 'Sample Club',
    ice_name: 'Sample Contact',
    ice_phone: '+440000000000',
  };

  it('carries result-bearing responses with a reason, ignoring result', () => {
    const lookupResult = lookupResponseSchema.parse({
      data: { ...riderData, result: 'invalid', reason: 'not_yet_valid' },
    });

    expect(lookupResult.reason).toBe('not_yet_valid');
    expect(lookupResult).not.toHaveProperty('result');
  });

  it('tolerates a null, missing or unknown reason', () => {
    expect(lookupResponseSchema.parse({ data: { ...riderData, reason: null } })).not.toHaveProperty(
      'reason',
    );
    expect(lookupResponseSchema.parse({ data: riderData })).not.toHaveProperty('reason');
    expect(
      lookupResponseSchema.parse({ data: { ...riderData, reason: 'something_new' } }).reason,
    ).toBe('something_new');
  });

  it('still parses a lookup whose reason is a number, with the reason absent', () => {
    const lookupResult = lookupResponseSchema.parse({ data: { ...riderData, reason: 5 } });

    expect(lookupResult.riderName).toBe('Sample Rider');
    expect(lookupResult).not.toHaveProperty('reason');
  });
});

describe('activateResponseSchema club cluster', () => {
  const activation = { scanner_uuid: 'uuid-1', authentication_token: 'token-1' };

  it('reads the cluster name into clubName and ignores clubs', () => {
    expect(
      activateResponseSchema.parse({
        data: {
          ...activation,
          club_cluster: { id: 3, name: CLUB_NAME },
          clubs: [{ id: 4, name: 'Other' }],
        },
      }),
    ).toEqual({ scannerUuid: 'uuid-1', authenticationToken: 'token-1', clubName: CLUB_NAME });
  });

  it.each([
    ['a missing cluster', undefined],
    ['a null cluster', null],
    ['a string cluster', 'Sample Club'],
    ['a cluster without a name', { id: 3 }],
    ['a cluster with a numeric name', { id: 3, name: 42 }],
    ['an array cluster', []],
  ])('never fails the activation on %s', (_description, clubCluster) => {
    expect(
      activateResponseSchema.parse({ data: { ...activation, club_cluster: clubCluster } }),
    ).toEqual({ scannerUuid: 'uuid-1', authenticationToken: 'token-1' });
  });

  it('ignores the old club_name', () => {
    expect(
      activateResponseSchema.parse({ data: { ...activation, club_name: 'Old' } }),
    ).not.toHaveProperty('clubName');
  });
});

describe('reportTagResponseSchema', () => {
  const reportedData = {
    inventory_number: 'TM-00000001',
    reason: 'tag_damaged',
    tag_status: 'revoked',
    rider_status: 'tag_damaged',
  };

  it.each(['reported', 'already_reported'] as const)('accepts status %s', (status) => {
    expect(reportTagResponseSchema.parse({ data: { ...reportedData, status } })).toEqual({
      status,
    });
  });

  it('reads only the status and exposes no other field', () => {
    expect(
      Object.keys(reportTagResponseSchema.parse({ data: { ...reportedData, status: 'reported' } })),
    ).toEqual(['status']);
  });

  it.each([['replaced'], ['REPORTED'], [''], ['pending']])(
    'rejects the unknown status %j instead of treating it as success',
    (status) => {
      const parsed = reportTagResponseSchema.safeParse({ data: { ...reportedData, status } });
      expect(parsed.success).toBe(false);
    },
  );

  it.each([
    ['an unwrapped body', { status: 'reported' }],
    ['a missing status', { data: {} }],
    ['a non-string status', { data: { status: 1 } }],
    ['a null status', { data: { status: null } }],
  ])('rejects %s', (_description, wireBody) => {
    expect(reportTagResponseSchema.safeParse(wireBody).success).toBe(false);
  });
});
