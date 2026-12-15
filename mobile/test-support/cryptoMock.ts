// expo-crypto backed by Node's crypto module, wired up in jest.setup.ts.
import { createHash, randomBytes, randomUUID } from 'node:crypto';

// Same values as the library's enums.
const CRYPTO_DIGEST_ALGORITHM = {
  SHA1: 'SHA-1',
  SHA256: 'SHA-256',
  SHA384: 'SHA-384',
  SHA512: 'SHA-512',
} as const;
const CRYPTO_ENCODING = { HEX: 'hex', BASE64: 'base64' } as const;

const NODE_HASH_NAME_BY_ALGORITHM: Record<string, string> = {
  [CRYPTO_DIGEST_ALGORITHM.SHA1]: 'sha1',
  [CRYPTO_DIGEST_ALGORITHM.SHA256]: 'sha256',
  [CRYPTO_DIGEST_ALGORITHM.SHA384]: 'sha384',
  [CRYPTO_DIGEST_ALGORITHM.SHA512]: 'sha512',
};

async function digestStringAsync(
  algorithm: string,
  data: string,
  options: { encoding?: string } = {},
): Promise<string> {
  const nodeHashName = NODE_HASH_NAME_BY_ALGORITHM[algorithm];
  if (nodeHashName === undefined) {
    throw new Error(`cryptoMock: unsupported digest algorithm "${algorithm}".`);
  }
  const encoding = options.encoding ?? CRYPTO_ENCODING.HEX;
  if (encoding !== CRYPTO_ENCODING.HEX && encoding !== CRYPTO_ENCODING.BASE64) {
    throw new Error(`cryptoMock: unsupported encoding "${encoding}".`);
  }
  return createHash(nodeHashName).update(data, 'utf8').digest(encoding);
}

function getRandomBytes(byteCount: number): Uint8Array {
  return new Uint8Array(randomBytes(byteCount));
}

export const cryptoModuleMock = {
  __esModule: true,
  CryptoDigestAlgorithm: CRYPTO_DIGEST_ALGORITHM,
  CryptoEncoding: CRYPTO_ENCODING,
  digestStringAsync,
  getRandomBytes,
  getRandomBytesAsync: async (byteCount: number) => getRandomBytes(byteCount),
  randomUUID: () => randomUUID(),
};
