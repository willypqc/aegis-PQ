import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToAddress } from '../solana/address';
import type { Address } from '@solana/kit';

export interface LocalGasKey {
  seed: Uint8Array;
  publicKey: Uint8Array;
  address: Address;
}

export function generateLocalGasKey(): LocalGasKey {
  const seed = new Uint8Array(32);
  crypto.getRandomValues(seed);
  return localGasKeyFromSeed(seed);
}

export function localGasKeyFromSeed(seed: Uint8Array): LocalGasKey {
  const publicKey = ed25519.getPublicKey(seed);
  return { seed, publicKey, address: bytesToAddress(publicKey) };
}

export function signEd25519(message: Uint8Array, seed: Uint8Array): Uint8Array {
  return ed25519.sign(message, seed);
}
