import { falcon512padded } from '@noble/post-quantum/falcon.js';
import { sha256, toHex } from './encoding';

export const FALCON_PUBLIC_KEY_BYTES = 897;
export const FALCON_SECRET_KEY_BYTES = 1281;
export const FALCON_SIGNATURE_BYTES = 666;

export interface FalconKeypair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export function generateFalconKeypair(): FalconKeypair {
  const kp = falcon512padded.keygen();
  return {
    publicKey: Uint8Array.from(kp.publicKey),
    secretKey: Uint8Array.from(kp.secretKey),
  };
}

export function publicKeyFingerprint(publicKey: Uint8Array): string {
  const h = toHex(sha256(publicKey));
  return `${h.slice(0, 8)}·${h.slice(8, 16)}·${h.slice(-8)}`;
}

export function signFalconIntent(secretKey: Uint8Array, message: Uint8Array): Uint8Array {
  const sig = falcon512padded.sign(message, secretKey);
  if (sig.length !== FALCON_SIGNATURE_BYTES) {
    throw new Error(`Expected 666-byte Falcon-512 signature, got ${sig.length}`);
  }
  return Uint8Array.from(sig);
}

export function verifyFalconSignature(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  if (publicKey.length !== FALCON_PUBLIC_KEY_BYTES || signature.length !== FALCON_SIGNATURE_BYTES) {
    return false;
  }
  try {
    return falcon512padded.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

const KEYPAIR_CHECK_MSG = new TextEncoder().encode('aegis-pq:keypair-check:v1');

export function verifyFalconKeypairMatches(kp: FalconKeypair): boolean {
  try {
    assertFalconKeypair(kp.publicKey, kp.secretKey);
    const sig = signFalconIntent(kp.secretKey, KEYPAIR_CHECK_MSG);
    return verifyFalconSignature(kp.publicKey, KEYPAIR_CHECK_MSG, sig);
  } catch {
    return false;
  }
}

export function assertFalconKeypair(publicKey: Uint8Array, secretKey: Uint8Array): void {
  if (publicKey.length !== FALCON_PUBLIC_KEY_BYTES || secretKey.length !== FALCON_SECRET_KEY_BYTES) {
    throw new Error('Key lengths must be 897 B (public) and 1,281 B (secret).');
  }
}
