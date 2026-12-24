import { fromBase64, looksLikeBase58Key, toBase64 } from '../crypto/encoding';
import { assertFalconKeypair, type FalconKeypair } from '../crypto/falcon';
import { generateLocalGasKey, localGasKeyFromSeed, type LocalGasKey } from '../crypto/gas-key';
import { FALCON_GATE_PROGRAM } from '../solana/constants';
import type { GateChainState } from '../solana/rpc';
import type { HistoryEntry } from './types';

const LS_FALCON = 'aegis_pq_falcon_v1';
const LS_GAS = 'aegis_pq_gas_v1';
const LS_HISTORY = 'aegis_pq_history_v1';
const LS_PRICE = 'aegis_pq_solusd_v1';
const LS_CHAIN_SNAP = 'aegis_pq_chain_snap_v1';

const LEGACY_FALCON = 'obsidian_pqc_falcon_v1';
const LEGACY_GAS = 'obsidian_pqc_gas_v1';
const LEGACY_HISTORY = 'obsidian_pqc_history_v1';
const LEGACY_PRICE = 'obsidian_pqc_solusd_v1';

function readFirst(keys: string[]): string | null {
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return raw;
    } catch {
      /* ignore quota / private mode */
    }
  }
  return null;
}

export function loadOrCreateGasKey(): LocalGasKey {
  try {
    const raw = readFirst([LS_GAS, LEGACY_GAS]);
    if (raw) {
      const seed = fromBase64(raw);
      if (seed.length === 32) {
        const key = localGasKeyFromSeed(seed);
        persistGasKey(key);
        return key;
      }
    }
  } catch {
    /* generate a fresh gas key below */
  }
  const fresh = generateLocalGasKey();
  persistGasKey(fresh);
  return fresh;
}

export function persistGasKey(key: LocalGasKey): void {
  try {
    localStorage.setItem(LS_GAS, toBase64(key.seed));
  } catch {
    /* ignore */
  }
}

export function loadFalcon(): FalconKeypair | null {
  try {
    const raw = readFirst([LS_FALCON, LEGACY_FALCON]);
    if (!raw) return null;
    const j = JSON.parse(raw) as { publicKey?: string; secretKey?: string };
    if (!j.publicKey || !j.secretKey) return null;
    const publicKey = fromBase64(j.publicKey);
    const secretKey = fromBase64(j.secretKey);
    assertFalconKeypair(publicKey, secretKey);
    return { publicKey, secretKey };
  } catch {
    return null;
  }
}

export function saveFalcon(kp: FalconKeypair | null): void {
  if (!kp) {
    localStorage.removeItem(LS_FALCON);
    localStorage.removeItem(LEGACY_FALCON);
    return;
  }
  localStorage.setItem(
    LS_FALCON,
    JSON.stringify({
      scheme: 'falcon-512-padded',
      program: FALCON_GATE_PROGRAM,
      publicKey: toBase64(kp.publicKey),
      secretKey: toBase64(kp.secretKey),
    }),
  );
}

export function exportFalconBackup(): string {
  return localStorage.getItem(LS_FALCON) || localStorage.getItem(LEGACY_FALCON) || '{}';
}

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = readFirst([LS_HISTORY, LEGACY_HISTORY]);
    if (raw) return JSON.parse(raw) as HistoryEntry[];
  } catch {
    /* ignore */
  }
  return [];
}

export function saveHistory(list: HistoryEntry[]): void {
  try {
    localStorage.setItem(LS_HISTORY, JSON.stringify(list.slice(0, 50)));
  } catch {
    /* ignore */
  }
}

export function clearHistory(): void {
  localStorage.removeItem(LS_HISTORY);
  localStorage.removeItem(LEGACY_HISTORY);
}

export interface StoredPrice {
  usd: number;
  at: number;
  source: string | null;
}

export function loadStoredPrice(): StoredPrice | null {
  try {
    const raw = readFirst([LS_PRICE, LEGACY_PRICE]);
    if (!raw) return null;
    const j = JSON.parse(raw) as { usd?: number; at?: number; source?: string | null };
    if (typeof j.usd === 'number' && j.usd > 0) {
      return { usd: j.usd, at: Number(j.at) || 0, source: j.source || null };
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function saveStoredPrice(usd: number, at: number, source: string): void {
  try {
    localStorage.setItem(LS_PRICE, JSON.stringify({ usd, at, source }));
  } catch {
    /* ignore */
  }
}

export const ED25519_IMPORT_HINT =
  'That looks like an Ed25519 Base58 Solana key. Aegis PQ uses Falcon-512 JSON keys (897-byte public key and 1,281-byte secret key). Paste a Falcon-512 backup JSON, or create a new Falcon-512 wallet.';

export function parseFalconBackup(raw: string): FalconKeypair {
  const text = raw.trim();
  if (!text) throw new Error('Paste a Falcon-512 backup JSON first.');

  if (looksLikeBase58Key(text) || (/^\d/.test(text) && text.length >= 32 && !text.startsWith('{'))) {
    throw new Error(ED25519_IMPORT_HINT);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    if (looksLikeBase58Key(text) || /^[1-9A-HJ-NP-Za-km-z]{32,90}$/.test(text)) {
      throw new Error(ED25519_IMPORT_HINT);
    }
    throw new Error('Invalid backup JSON. Aegis PQ expects a Falcon-512 JSON key, not an Ed25519 Base58 secret.');
  }

  if (Array.isArray(parsed) && parsed.every((n) => typeof n === 'number')) {
    throw new Error(ED25519_IMPORT_HINT);
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup JSON.');
  }

  const j = parsed as { publicKey?: unknown; secretKey?: unknown; scheme?: unknown };
  if (typeof j.publicKey !== 'string' || typeof j.secretKey !== 'string') {
    throw new Error('Backup JSON must include Base64 publicKey and secretKey fields for a Falcon-512 key.');
  }

  const publicKey = fromBase64(j.publicKey);
  const secretKey = fromBase64(j.secretKey);
  if (publicKey.length === 32 || secretKey.length === 32 || secretKey.length === 64) {
    throw new Error(ED25519_IMPORT_HINT);
  }
  assertFalconKeypair(publicKey, secretKey);
  return { publicKey, secretKey };
}

export interface StoredChainSnapshot {
  gateState: GateChainState;
  gasBalance: bigint;
}

export function loadChainSnapshot(gate: string, payer: string): StoredChainSnapshot | null {
  try {
    const raw = localStorage.getItem(LS_CHAIN_SNAP);
    if (!raw) return null;
    const j = JSON.parse(raw) as {
      gate?: string;
      payer?: string;
      registered?: boolean;
      exists?: boolean;
      owner?: string | null;
      balanceLamports?: string;
      rentExemptMin?: string;
      spendableLamports?: string;
      nonce?: string;
      dataLen?: number;
      gasBalance?: string;
    };
    if (j.gate !== gate || j.payer !== payer) return null;
    return {
      gateState: {
        registered: Boolean(j.registered),
        exists: Boolean(j.exists),
        owner: j.owner ?? null,
        balanceLamports: BigInt(j.balanceLamports || '0'),
        rentExemptMin: BigInt(j.rentExemptMin || '8120000'),
        spendableLamports: BigInt(j.spendableLamports || '0'),
        nonce: BigInt(j.nonce || '0'),
        dataLen: Number(j.dataLen) || 0,
      },
      gasBalance: BigInt(j.gasBalance || '0'),
    };
  } catch {
    return null;
  }
}

export function saveChainSnapshot(gate: string, payer: string, gateState: GateChainState, gasBalance: bigint): void {
  try {
    localStorage.setItem(
      LS_CHAIN_SNAP,
      JSON.stringify({
        gate,
        payer,
        registered: gateState.registered,
        exists: gateState.exists,
        owner: gateState.owner,
        balanceLamports: gateState.balanceLamports.toString(),
        rentExemptMin: gateState.rentExemptMin.toString(),
        spendableLamports: gateState.spendableLamports.toString(),
        nonce: gateState.nonce.toString(),
        dataLen: gateState.dataLen,
        gasBalance: gasBalance.toString(),
      }),
    );
  } catch {
    /* ignore */
  }
}
