import { getProgramDerivedAddress, type Address } from '@solana/kit';
import { sha256, u64le } from '../crypto/encoding';
import { addressToBytes } from './address';
import { FALCON_GATE_PROGRAM, GATE_MESSAGE_DOMAIN, GATE_PDA_SEED } from './constants';

const enc = new TextEncoder();

export async function deriveGatePda(
  publicKey: Uint8Array,
): Promise<{ gate: Address; bump: number; keyHash: Uint8Array }> {
  const keyHash = sha256(publicKey);
  const [gate, bump] = await getProgramDerivedAddress({
    programAddress: FALCON_GATE_PROGRAM,
    seeds: [enc.encode(GATE_PDA_SEED), keyHash],
  });
  return { gate, bump, keyHash };
}

export function computeGateMessage(
  gate: Address,
  recipient: Address,
  amountLamports: bigint,
  nonce: bigint,
): Uint8Array {
  return sha256(
    enc.encode(GATE_MESSAGE_DOMAIN),
    addressToBytes(gate),
    addressToBytes(recipient),
    u64le(amountLamports),
    u64le(nonce),
  );
}
