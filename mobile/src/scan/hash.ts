// Roster matching rule (dad's contract): the roster key is the SHA-256 hex of the lowercase 64-char
// QR text itself, as a UTF-8 string. It is NOT hex-decoded to 32 bytes first.
import * as Crypto from 'expo-crypto';

export function sha256Hex(text: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text, {
    encoding: Crypto.CryptoEncoding.HEX,
  });
}
