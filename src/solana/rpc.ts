import type { Address } from '@solana/kit';
import { fromBase64, toBase64 } from '../crypto/encoding';
import { FALCON_GATE_PROGRAM, GATE_LEN_DEFAULT, RPC_URL } from './constants';

let rpcId = 1;

interface RpcErrorBody {
  error?: { message?: string };
  result?: unknown;
}

export async function rpcCall<T = unknown>(method: string, params: unknown[]): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(RPC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method, params }),
        cache: 'no-store',
      });
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      const json = (await res.json()) as RpcErrorBody;
      if (json.error) {
        throw new Error(json.error.message || JSON.stringify(json.error));
      }
      return json.result as T;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export interface GateChainState {
  registered: boolean;
  exists: boolean;
  owner: string | null;
  balanceLamports: bigint;
  rentExemptMin: bigint;
  spendableLamports: bigint;
  nonce: bigint;
  dataLen: number;
}

export async function fetchGateState(gate: Address): Promise<GateChainState> {
  const [infoRes, rentMin] = await Promise.all([
    rpcCall<{ value: { lamports: number; owner: string; data: [string, string] } | null }>('getAccountInfo', [
      gate,
      { encoding: 'base64', commitment: 'confirmed' },
    ]),
    rpcCall<number>('getMinimumBalanceForRentExemption', [GATE_LEN_DEFAULT]),
  ]);

  const acct = infoRes.value;
  const rentExemptMin = BigInt(rentMin);
  if (!acct) {
    return {
      registered: false,
      exists: false,
      owner: null,
      balanceLamports: 0n,
      rentExemptMin,
      spendableLamports: 0n,
      nonce: 0n,
      dataLen: 0,
    };
  }

  const balanceLamports = BigInt(acct.lamports);
  const raw = fromBase64(acct.data[0] ?? '');
  const registered = acct.owner === FALCON_GATE_PROGRAM && raw.length >= 16;
  const nonce = registered ? new DataView(raw.buffer, raw.byteOffset, 8).getBigUint64(0, true) : 0n;
  const spendableLamports = registered
    ? balanceLamports > rentExemptMin
      ? balanceLamports - rentExemptMin
      : 0n
    : 0n;

  return {
    registered,
    exists: true,
    owner: acct.owner,
    balanceLamports,
    rentExemptMin,
    spendableLamports,
    nonce,
    dataLen: raw.length,
  };
}

export async function fetchBalance(addr: Address): Promise<bigint> {
  const res = await rpcCall<{ value: number }>('getBalance', [addr, { commitment: 'confirmed' }]);
  return BigInt(res.value);
}

export async function getLatestBlockhash(): Promise<string> {
  const res = await rpcCall<{ value: { blockhash: string } }>('getLatestBlockhash', [{ commitment: 'confirmed' }]);
  return res.value.blockhash;
}

export async function sendAndConfirmWire(
  wire: Uint8Array,
): Promise<{ signature: string; computeUnits: number | null; slot: number | null }> {
  const b64 = toBase64(wire);
  const sig = await rpcCall<string>('sendTransaction', [
    b64,
    { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 3 },
  ]);

  for (let i = 0; i < 45; i++) {
    await new Promise((r) => setTimeout(r, 900));
    const st = await rpcCall<{ value: ({ confirmationStatus: string; err: unknown; slot: number } | null)[] }>(
      'getSignatureStatuses',
      [[sig], { searchTransactionHistory: true }],
    );
    const s = st.value[0];
    if (s) {
      if (s.err) throw new Error(`Transaction failed on-chain: ${JSON.stringify(s.err)}`);
      if (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized') {
        let cu: number | null = null;
        try {
          const tx = await rpcCall<{ meta?: { computeUnitsConsumed?: number } } | null>('getTransaction', [
            sig,
            { encoding: 'json', commitment: 'confirmed', maxSupportedTransactionVersion: 0 },
          ]);
          cu = tx?.meta?.computeUnitsConsumed ?? null;
        } catch {
          /* confirmation already succeeded */
        }
        return { signature: sig, computeUnits: cu, slot: s.slot };
      }
    }
  }
  throw new Error(`Confirmation timed out for ${sig}`);
}

export function isUnregisteredFundedVault(state: GateChainState): boolean {
  return !state.registered && state.balanceLamports > 0n;
}

export function friendlyChainError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('may not be used to pay transaction fees') || lower.includes('accountnotfound')) {
    return 'The Devnet fee payer does not have enough SOL to pay network fees. Copy the fee payer address and fund it from the Devnet faucet, then try again.';
  }
  if (message.includes('0x1772') || lower.includes('alreadyregistered') || lower.includes('already registered')) {
    return 'Falcon Gate requires a 0 SOL vault balance before initial registration. Generate a fresh Falcon-512 vault keypair, keep your funded Local Gas Key, then register the new empty vault.';
  }
  return message;
}
