import type { Address } from '@solana/kit';

export const RPC_URL = 'https://api.devnet.solana.com';
export const DEFAULT_RPC_URLS: readonly string[] = [RPC_URL];
export const RPC_STORAGE_KEY = 'aegis_pq_rpc_v1';
export const FALCON_GATE_PROGRAM = 'EuWkFQMKpEEnsKJsDVbK2TCkWPD8i8TX3YvNr9Nt1suH' as Address;
export const SYSTEM_PROGRAM = '11111111111111111111111111111111' as Address;
export const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111' as Address;

export const REGISTER_DISC = new Uint8Array([0xd3, 0x7c, 0x43, 0x0f, 0xd3, 0xc2, 0xb2, 0xf0]);
export const TRANSFER_DISC = new Uint8Array([0xa3, 0x34, 0xc8, 0xe7, 0x8c, 0x03, 0x45, 0xba]);
export const GATE_LEN_DEFAULT = 1040;
export const LAMPORTS_PER_SOL = 1_000_000_000n;
export const MIN_FEE_PAYER_LAMPORTS = 10_000_000n; // 0.01 SOL
export const GATE_MESSAGE_DOMAIN = 'quantum-ready:gate:';
export const GATE_PDA_SEED = 'gate';

export const FAUCET_URL = 'https://faucet.solana.com';
export const EXPLORER_CLUSTER = 'devnet';

export function validateRpcUrl(raw: string): string {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid RPC URL (e.g. https://api.devnet.solana.com).');
  }
  const isLoopback =
    parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '::1';
  if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLoopback)) {
    return parsed.toString().replace(/\/+$/, '');
  }
  throw new Error('RPC URL must use https:// (or http://localhost for a local validator).');
}
