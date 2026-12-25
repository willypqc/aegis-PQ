import { describe, expect, it } from 'vitest';
import {
  concatBytes,
  decodeBase58,
  encodeBase58,
  fromBase64,
  fromHex,
  looksLikeBase58Key,
  sha256,
  toBase64,
  toHex,
  u32le,
  u64le,
} from '../src/crypto/encoding';

describe('encoding', () => {
  it('round-trips hex and rejects invalid characters or odd length', () => {
    const bytes = new Uint8Array([0, 1, 15, 16, 255]);
    expect(toHex(bytes)).toBe('00010f10ff');
    expect(fromHex('0x00010F10ff')).toEqual(bytes);
    expect(() => fromHex('abc')).toThrow('Invalid hex length');
    expect(() => fromHex('zz')).toThrow('Invalid hex character');
  });

  it('round-trips base64', () => {
    const bytes = new Uint8Array([1, 2, 3, 250, 254, 255]);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });

  it('round-trips base58 including empty, all-zero, leading-zero, 32-byte, and 64-byte payloads', () => {
    expect(encodeBase58(new Uint8Array(0))).toBe('');
    expect(decodeBase58('')).toEqual(new Uint8Array(0));

    const allZero32 = new Uint8Array(32);
    const encZero = encodeBase58(allZero32);
    expect(encZero).toBe('1'.repeat(32));
    expect(decodeBase58(encZero)).toEqual(allZero32);

    const leadZero64 = new Uint8Array(64);
    leadZero64[0] = 0;
    leadZero64[1] = 0;
    leadZero64[2] = 42;
    leadZero64[63] = 255;
    expect(decodeBase58(encodeBase58(leadZero64))).toEqual(leadZero64);

    const full64 = new Uint8Array(64);
    for (let i = 0; i < 64; i++) full64[i] = (i * 7 + 3) & 0xff;
    expect(decodeBase58(encodeBase58(full64))).toEqual(full64);

    // 33-byte payload starting with zero must NOT be truncated to 32 bytes
    const len33 = new Uint8Array(33);
    len33[0] = 0;
    len33[1] = 1;
    len33[32] = 9;
    expect(decodeBase58(encodeBase58(len33))).toEqual(len33);
  });

  it('rejects invalid base58 characters', () => {
    expect(() => decodeBase58('0OIl')).toThrow('Invalid base58 character');
  });

  it('detects Base58 Ed25519 keys accurately', () => {
    const key32 = new Uint8Array(32).fill(7);
    expect(looksLikeBase58Key(encodeBase58(key32))).toBe(true);
    expect(looksLikeBase58Key('{"publicKey":"abc"}')).toBe(false);
    expect(looksLikeBase58Key('short')).toBe(false);
  });

  it('encodes little-endian integers and concatenates/hashes bytes', () => {
    expect(Array.from(u32le(0x04030201))).toEqual([1, 2, 3, 4]);
    expect(Array.from(u64le(0x0807060504030201n))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(concatBytes(new Uint8Array([1, 2]), new Uint8Array([3]))).toEqual(new Uint8Array([1, 2, 3]));
    expect(toHex(sha256(new Uint8Array(0)))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });
});
