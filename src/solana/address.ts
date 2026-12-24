import { getAddressDecoder, getAddressEncoder, type Address } from '@solana/kit';

const addrEnc = getAddressEncoder();
const addrDec = getAddressDecoder();

export function addressToBytes(addr: string): Uint8Array {
  return new Uint8Array(addrEnc.encode(addr as Address));
}

export function bytesToAddress(bytes: Uint8Array): Address {
  return addrDec.decode(bytes);
}

export function isValidSolanaAddress(str: string): boolean {
  try {
    const b = addressToBytes(str.trim());
    return b.length === 32;
  } catch {
    return false;
  }
}

export function shortAddr(addr: string, head = 6, tail = 6): string {
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

export function explorerTx(sig: string): string {
  return `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
}

export function explorerAddr(addr: string): string {
  return `https://explorer.solana.com/address/${addr}?cluster=devnet`;
}
