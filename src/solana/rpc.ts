import type { Address } from '@solana/kit';
import { fromBase64, toBase64 } from '../crypto/encoding';
import { DEFAULT_RPC_URLS, FALCON_GATE_PROGRAM, GATE_LEN_DEFAULT, RPC_STORAGE_KEY, validateRpcUrl } from './constants';

let rpcId = 1;

interface RpcErrorBody {
  error?: { code?: number; message?: string; data?: unknown };
  result?: unknown;
}

/** Deterministic JSON-RPC error returned by the Solana node (should not be retried). */
export class RpcResponseError extends Error {
  readonly code?: number;
  readonly data?: unknown;

  constructor(message: string, code?: number, data?: unknown) {
    super(message);
    this.name = 'RpcResponseError';
    this.code = code;
    this.data = data;
  }
}

export function getCustomRpcUrl(): string | null {
  try {
    const raw = localStorage.getItem(RPC_STORAGE_KEY);
    if (!raw) return null;
    return validateRpcUrl(raw);
  } catch {
    return null;
  }
}

export function setCustomRpcUrl(url: string | null): string | null {
  if (!url || !url.trim()) {
    try {
      localStorage.removeItem(RPC_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    return null;
  }
  const clean = validateRpcUrl(url);
  localStorage.setItem(RPC_STORAGE_KEY, clean);
  return clean;
}

export function getRpcEndpoints(): string[] {
  const custom = getCustomRpcUrl();
  const list = custom ? [custom, ...DEFAULT_RPC_URLS] : [...DEFAULT_RPC_URLS];
  return Array.from(new Set(list));
}

export interface RpcCallOptions {
  endpoints?: readonly string[];
  timeoutMs?: number;
  maxAttempts?: number;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function rpcCall<T = unknown>(
  method: string,
  params: unknown[],
  options: RpcCallOptions = {},
): Promise<T> {
  const endpoints = options.endpoints && options.endpoints.length > 0 ? options.endpoints : getRpcEndpoints();
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maxAttempts = options.maxAttempts ?? Math.max(3, endpoints.length * 2);

  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const endpoint = endpoints[attempt % endpoints.length]!;
    try {
      const res = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method, params }),
          cache: 'no-store',
        },
        timeoutMs,
      );
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`RPC HTTP ${res.status} from ${endpoint}`);
        if (attempt + 1 < maxAttempts) {
          await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        }
        continue;
      }
      if (!res.ok) {
        throw new RpcResponseError(`RPC HTTP ${res.status} from ${endpoint}`, res.status);
      }
      const json = (await res.json()) as RpcErrorBody;
      if (json.error) {
        throw new RpcResponseError(
          json.error.message || JSON.stringify(json.error),
          json.error.code,
          json.error.data,
        );
      }
      return json.result as T;
    } catch (e) {
      // Never retry deterministic JSON-RPC / non-retryable HTTP errors.
      if (e instanceof RpcResponseError) throw e;
      lastErr = e;
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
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

export interface SimulationResult {
  ok: boolean;
  err: unknown;
  logs: string[];
  unitsConsumed: number | null;
}

export async function simulateWireTransaction(wire: Uint8Array, sigVerify = false): Promise<SimulationResult> {
  const b64 = toBase64(wire);
  const res = await rpcCall<{
    value: { err: unknown; logs?: string[] | null; unitsConsumed?: number | null };
  }>('simulateTransaction', [
    b64,
    {
      encoding: 'base64',
      sigVerify,
      replaceRecentBlockhash: !sigVerify,
      commitment: 'confirmed',
    },
  ]);
  const v = res.value;
  return {
    ok: v.err === null || v.err === undefined,
    err: v.err ?? null,
    logs: Array.isArray(v.logs) ? v.logs : [],
    unitsConsumed: typeof v.unitsConsumed === 'number' ? v.unitsConsumed : null,
  };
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
  if (lower.includes('blockhash not found')) {
    return 'The Solana blockhash expired before landing. Please try again.';
  }
  if (lower.includes('insufficient funds') || lower.includes('insufficient lamports')) {
    return 'Insufficient SOL balance for this transaction and network fees.';
  }
  if (lower.includes('nonce') || lower.includes('replay')) {
    return 'Vault nonce changed on-chain. Refresh and review the transfer before signing again.';
  }
  if (lower.includes('invalid signature') || lower.includes('signature verification failed')) {
    return 'Falcon-512 signature verification failed on-chain. Confirm your imported keypair matches the registered vault.';
  }
  return message;
}
