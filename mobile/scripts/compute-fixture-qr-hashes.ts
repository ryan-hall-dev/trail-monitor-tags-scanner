// Prints the qr_id_hash of every demo fixture and checks it against the value embedded in
// src/api/fake/fixtures.ts. Run after adding or changing a fixture QR text:
//   npx tsx scripts/compute-fixture-qr-hashes.ts
// Matching rule (dad's contract): SHA-256 of the lowercase 64-char QR text itself, NOT hex-decoded.
import { createHash } from 'node:crypto';

import { DEMO_TAG_FIXTURES } from '../src/api/fake/fixtures';

export function computeQrIdHash(qrText: string): string {
  return createHash('sha256').update(qrText.toLowerCase(), 'utf8').digest('hex');
}

function main(): void {
  let mismatchCount = 0;
  for (const fixture of DEMO_TAG_FIXTURES) {
    const computedQrIdHash = computeQrIdHash(fixture.qrText);
    const isEmbeddedHashCorrect = computedQrIdHash === fixture.qrIdHash;
    if (!isEmbeddedHashCorrect) mismatchCount += 1;
    console.log(
      `${fixture.fixtureId}: ${computedQrIdHash}${isEmbeddedHashCorrect ? '' : '  <- MISMATCH, update fixtures.ts'}`,
    );
  }
  if (mismatchCount > 0) {
    console.error(`${mismatchCount} fixture hash(es) are out of date.`);
    process.exit(1);
  }
}

if (require.main === module) main();
