import { describe, expect, it } from 'vitest';
import {
  FALCON_PUBLIC_KEY_BYTES,
  FALCON_SECRET_KEY_BYTES,
  FALCON_SIGNATURE_BYTES,
  assertFalconKeypair,
  generateFalconKeypair,
  publicKeyFingerprint,
  signFalconIntent,
  verifyFalconKeypairMatches,
  verifyFalconSignature,
} from '../src/crypto/falcon';

describe('falcon-512', () => {
  it('generates valid keypairs, signs 666-byte signatures, and verifies them', () => {
    const kp = generateFalconKeypair();
    expect(kp.publicKey.length).toBe(FALCON_PUBLIC_KEY_BYTES);
    expect(kp.secretKey.length).toBe(FALCON_SECRET_KEY_BYTES);
    expect(() => assertFalconKeypair(kp.publicKey, kp.secretKey)).not.toThrow();

    const msg = new TextEncoder().encode('hello post-quantum solana');
    const sig = signFalconIntent(kp.secretKey, msg);
    expect(sig.length).toBe(FALCON_SIGNATURE_BYTES);
    expect(verifyFalconSignature(kp.publicKey, msg, sig)).toBe(true);
    expect(verifyFalconSignature(kp.publicKey, new TextEncoder().encode('tampered'), sig)).toBe(false);
    expect(verifyFalconKeypairMatches(kp)).toBe(true);
    expect(publicKeyFingerprint(kp.publicKey)).toMatch(/^[0-9a-f]{8}·[0-9a-f]{8}·[0-9a-f]{8}$/);
  });

  it('rejects mismatched keypairs and wrong lengths', () => {
    const a = generateFalconKeypair();
    const b = generateFalconKeypair();
    expect(verifyFalconKeypairMatches({ publicKey: a.publicKey, secretKey: b.secretKey })).toBe(false);
    expect(() => assertFalconKeypair(new Uint8Array(32), new Uint8Array(64))).toThrow();
    expect(verifyFalconSignature(a.publicKey, new Uint8Array(1), new Uint8Array(10))).toBe(false);
  });
});
