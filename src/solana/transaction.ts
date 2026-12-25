import type { Address } from '@solana/kit';
import { concatBytes, decodeBase58, encodeBase58 } from '../crypto/encoding';
import { signEd25519, type LocalGasKey } from '../crypto/gas-key';
import { addressToBytes } from './address';
import type { RawInstruction } from './instructions';

export function encodeShortVec(len: number): Uint8Array {
  if (!Number.isInteger(len) || len < 0) throw new Error('Invalid shortvec length');
  const out: number[] = [];
  let rem = len;
  while (true) {
    let elem = rem & 0x7f;
    rem >>= 7;
    if (rem === 0) {
      out.push(elem);
      break;
    }
    elem |= 0x80;
    out.push(elem);
  }
  return new Uint8Array(out);
}

export function compileLegacyMessage(
  feePayer: Address,
  recentBlockhash: string,
  instructions: RawInstruction[],
): Uint8Array {
  const metaMap = new Map<string, { pubkey: Address; isSigner: boolean; isWritable: boolean }>();
  const touch = (pubkey: Address, isSigner: boolean, isWritable: boolean) => {
    const existing = metaMap.get(pubkey);
    if (!existing) {
      metaMap.set(pubkey, { pubkey, isSigner, isWritable });
    } else {
      existing.isSigner = existing.isSigner || isSigner;
      existing.isWritable = existing.isWritable || isWritable;
    }
  };

  touch(feePayer, true, true);
  for (const ix of instructions) {
    for (const k of ix.keys) touch(k.pubkey, k.isSigner, k.isWritable);
    touch(ix.programId, false, false);
  }

  const all = Array.from(metaMap.values());
  const rank = (m: { pubkey: Address; isSigner: boolean; isWritable: boolean }) => {
    if (m.pubkey === feePayer) return 0;
    if (m.isSigner && m.isWritable) return 1;
    if (m.isSigner && !m.isWritable) return 2;
    if (!m.isSigner && m.isWritable) return 3;
    return 4;
  };
  all.sort((a, b) => rank(a) - rank(b) || (a.pubkey < b.pubkey ? -1 : a.pubkey > b.pubkey ? 1 : 0));

  const numRequiredSignatures = all.filter((m) => m.isSigner).length;
  const numReadonlySignedAccounts = all.filter((m) => m.isSigner && !m.isWritable).length;
  const numReadonlyUnsignedAccounts = all.filter((m) => !m.isSigner && !m.isWritable).length;

  const indexOf = new Map<string, number>();
  all.forEach((m, i) => indexOf.set(m.pubkey, i));

  const header = new Uint8Array([numRequiredSignatures, numReadonlySignedAccounts, numReadonlyUnsignedAccounts]);
  const keyBytes = concatBytes(encodeShortVec(all.length), ...all.map((m) => addressToBytes(m.pubkey)));
  const bhBytes = decodeBase58(recentBlockhash);
  if (bhBytes.length !== 32) throw new Error('Invalid blockhash length');

  const compiledIxs = instructions.map((ix) => {
    const progIdx = indexOf.get(ix.programId);
    if (progIdx === undefined) throw new Error('Missing program index');
    const accIdxs = new Uint8Array(
      ix.keys.map((k) => {
        const idx = indexOf.get(k.pubkey);
        if (idx === undefined) throw new Error('Missing account index');
        return idx;
      }),
    );
    return concatBytes(
      new Uint8Array([progIdx]),
      encodeShortVec(accIdxs.length),
      accIdxs,
      encodeShortVec(ix.data.length),
      ix.data,
    );
  });

  return concatBytes(header, keyBytes, bhBytes, encodeShortVec(compiledIxs.length), ...compiledIxs);
}

export function serializeUnsignedLegacyTransaction(messageBytes: Uint8Array): Uint8Array {
  return concatBytes(encodeShortVec(1), new Uint8Array(64), messageBytes);
}

export function signLegacyTransaction(
  message: Uint8Array,
  gasKey: LocalGasKey,
): { wire: Uint8Array; signature: string } {
  const sig = signEd25519(message, gasKey.seed);
  const wire = concatBytes(encodeShortVec(1), sig, message);
  return { wire, signature: encodeBase58(sig) };
}

/**
 * Minimal compatibility wrapper for injected Solana providers.
 * Wallet Standard providers should receive serializeUnsignedLegacyTransaction() bytes directly.
 */
export function buildProviderTxShim(messageBytes: Uint8Array, feePayer?: Address, recentBlockhash?: string) {
  const wire = serializeUnsignedLegacyTransaction(messageBytes);
  return {
    version: 'legacy' as const,
    feePayer: feePayer ? { toBase58: () => feePayer, toBytes: () => addressToBytes(feePayer) } : undefined,
    recentBlockhash,
    signatures: [{ signature: null, publicKey: feePayer ? { toBase58: () => feePayer } : undefined }],
    compileMessage: () => ({ serialize: () => messageBytes }),
    serializeMessage: () => messageBytes,
    serialize: () => wire,
  };
}
