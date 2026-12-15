import { createHash } from 'node:crypto';

import { DEMO_TAG_FIXTURES } from '../../src/api/fake/fixtures';
import { sha256Hex } from '../../src/scan/hash';

describe('sha256Hex', () => {
  it('matches the published SHA-256 test vectors', async () => {
    await expect(sha256Hex('abc')).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    await expect(sha256Hex('')).resolves.toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it.each(DEMO_TAG_FIXTURES.map((fixture) => [fixture.fixtureId, fixture] as const))(
    'matches the roster qr_id_hash of fixture %s',
    async (_fixtureId, fixture) => {
      await expect(sha256Hex(fixture.qrText)).resolves.toBe(fixture.qrIdHash);
    },
  );

  it('hashes the 64-char QR text itself, not its hex-decoded bytes', async () => {
    const qrText = DEMO_TAG_FIXTURES[0].qrText;
    const hashOfHexDecodedBytes = createHash('sha256')
      .update(Buffer.from(qrText, 'hex'))
      .digest('hex');

    const qrIdHash = await sha256Hex(qrText);

    expect(qrIdHash).not.toBe(hashOfHexDecodedBytes);
    expect(qrIdHash).toBe(createHash('sha256').update(qrText, 'utf8').digest('hex'));
  });

  it('returns 64 lowercase hex characters', async () => {
    await expect(sha256Hex('0A11CE00'.repeat(8))).resolves.toMatch(/^[0-9a-f]{64}$/);
  });
});
