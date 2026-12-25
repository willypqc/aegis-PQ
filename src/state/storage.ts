import { fromBase64, looksLikeBase58Key, toBase64 } from '../crypto/encoding';
import {
  assertFalconKeypair,
  verifyFalconKeypairMatches,
  type FalconKeypair,
} from '../crypto/falcon';
import { generateLocalGasKey, localGasKeyFromSeed, type LocalGasKey } from '../crypto/gas-key';
import { decryptString, encryptString, isEncryptedEnvelope } from '../crypto/vault-crypto';
import { FALCON_GATE_PROGRAM } from '../solana/constants';
import type { GateChainState } from '../solana/rpc';
import type { HistoryEntry } from './types';
import { activeWallet, addWallet, isStoreEncrypted, isStoreLocked, updateActive } from './wallets';

const LS_GAS = 'aegis_pq_gas_v1';
const LS_PRICE = 'aegis_pq_solusd_v1';
const LS_CHAIN_SNAPS = 'aegis_pq_chain_snaps_v1';
const LS_CHAIN_SNAP_LEGACY = 'aegis_pq_chain_snap_v1';

const LEGACY_GAS = 'obsidian_pqc_gas_v1';
const LEGACY_PRICE = 'obsidian_pqc_solusd_v1';
const MAX_SNAPSHOTS = 10;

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
    const raw = activeWallet()?.gas ?? (!isStoreEncrypted() ? readFirst([LS_GAS, LEGACY_GAS]) : null);
    if (raw) {
      const seed = fromBase64(raw);
      if (seed.length === 32) {
        return localGasKeyFromSeed(seed);
      }
    }
  } catch (e) {
    // Never replace the gas key of an existing wallet.
    if (localStorage.getItem('aegis_pq_wallets_v1') || isStoreEncrypted()) throw e;
  }
  const fresh = generateLocalGasKey();
  if (!isStoreLocked() && !isStoreEncrypted()) {
    persistGasKey(fresh);
  }
  return fresh;
}

export function persistGasKey(key: LocalGasKey): void {
  if (isStoreEncrypted()) return;
  try {
    localStorage.setItem(LS_GAS, toBase64(key.seed));
  } catch {
    /* ignore */
  }
}

export function loadFalcon(): FalconKeypair | null {
  try {
    const raw = activeWallet()?.falcon;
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

export function falconJson(kp: FalconKeypair): string {
  return JSON.stringify({
    scheme: 'falcon-512-padded',
    program: FALCON_GATE_PROGRAM,
    publicKey: toBase64(kp.publicKey),
    secretKey: toBase64(kp.secretKey),
  });
}

/** Saves into the active wallet, or creates the first one. */
export function saveFalcon(kp: FalconKeypair): void {
  const falcon = falconJson(kp);
  const current = activeWallet();
  if (!current) {
    const gas = readFirst([LS_GAS, LEGACY_GAS]);
    if (!gas) throw new Error('Browser storage is unavailable.');
    // Ensure legacy gas key is mirrored under the current key before creating the wallet record.
    persistGasKey(localGasKeyFromSeed(fromBase64(gas)));
    addWallet({ name: 'Vault 1', falcon, gas, backedUp: false });
  } else {
    let prevPk: string | null;
    try {
      prevPk = (JSON.parse(current.falcon) as { publicKey?: string }).publicKey ?? null;
    } catch {
      prevPk = null;
    }
    if (prevPk !== toBase64(kp.publicKey)) {
      updateActive({ falcon, backedUp: false, history: [] });
    }
  }
}

export function exportFalconBackup(includeGasKey = false): string {
  const w = activeWallet();
  if (!w) return '{}';
  if (!includeGasKey) return w.falcon;
  try {
    const parsed = JSON.parse(w.falcon) as Record<string, unknown>;
    return JSON.stringify({ ...parsed, gasSeed: w.gas });
  } catch {
    return w.falcon;
  }
}

export async function exportEncryptedBackup(
  passphrase: string,
  includeGasKey = false,
  iterations?: number,
): Promise<string> {
  const plain = exportFalconBackup(includeGasKey);
  const env = await encryptString(plain, passphrase, iterations);
  return JSON.stringify(env, null, 2);
}

export function loadHistory(): HistoryEntry[] {
  return activeWallet()?.history ?? [];
}

export function saveHistory(list: HistoryEntry[]): void {
  updateActive({ history: list.slice(0, 50) });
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

export interface ParsedBackup extends FalconKeypair {
  gasSeed?: string;
}

export function isEncryptedBackupText(raw: string): boolean {
  try {
    return isEncryptedEnvelope(JSON.parse(raw.trim()));
  } catch {
    return false;
  }
}

export function parseFalconBackup(raw: string, opts: { verifyMatch?: boolean } = {}): ParsedBackup {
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

  if (isEncryptedEnvelope(parsed)) {
    throw new Error('This backup is encrypted. Enter your backup passphrase to decrypt it.');
  }

  if (Array.isArray(parsed) && parsed.every((n) => typeof n === 'number')) {
    throw new Error(ED25519_IMPORT_HINT);
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup JSON.');
  }

  const j = parsed as { publicKey?: unknown; secretKey?: unknown; gasSeed?: unknown };
  if (typeof j.publicKey !== 'string' || typeof j.secretKey !== 'string') {
    throw new Error('Backup JSON must include Base64 publicKey and secretKey fields for a Falcon-512 key.');
  }

  const publicKey = fromBase64(j.publicKey);
  const secretKey = fromBase64(j.secretKey);
  if (publicKey.length === 32 || secretKey.length === 32 || secretKey.length === 64) {
    throw new Error(ED25519_IMPORT_HINT);
  }
  assertFalconKeypair(publicKey, secretKey);

  if (opts.verifyMatch !== false && !verifyFalconKeypairMatches({ publicKey, secretKey })) {
    throw new Error('The public key and secret key in this backup do not match.');
  }

  let gasSeed: string | undefined;
  if (typeof j.gasSeed === 'string' && j.gasSeed.length > 0) {
    try {
      if (fromBase64(j.gasSeed).length === 32) {
        gasSeed = j.gasSeed;
      }
    } catch {
      /* ignore invalid optional gas seed */
    }
  }

  return gasSeed ? { publicKey, secretKey, gasSeed } : { publicKey, secretKey };
}

export async function parseFalconBackupWithPassphrase(raw: string, passphrase?: string): Promise<ParsedBackup> {
  const text = raw.trim();
  if (!text) throw new Error('Paste a Falcon-512 backup JSON first.');
  try {
    const parsed: unknown = JSON.parse(text);
    if (isEncryptedEnvelope(parsed)) {
      if (!passphrase) {
        throw new Error('This backup is encrypted. Enter your backup passphrase to decrypt it.');
      }
      const decrypted = await decryptString(parsed, passphrase);
      return parseFalconBackup(decrypted);
    }
  } catch (e) {
    if (e instanceof Error && e.message !== 'Unexpected' && !e.message.includes('JSON')) {
      throw e;
    }
  }
  return parseFalconBackup(text);
}

export interface StoredChainSnapshot {
  gateState: GateChainState;
  gasBalance: bigint;
}

interface RawChainSnapshot {
  registered?: boolean;
  exists?: boolean;
  owner?: string | null;
  balanceLamports?: string;
  rentExemptMin?: string;
  spendableLamports?: string;
  nonce?: string;
  dataLen?: number;
  gasBalance?: string;
  at?: number;
}

function readSnapshotMap(): Record<string, RawChainSnapshot> {
  try {
    const raw = localStorage.getItem(LS_CHAIN_SNAPS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, RawChainSnapshot>)
      : {};
  } catch {
    return {};
  }
}

export function loadChainSnapshot(gate: string, payer: string): StoredChainSnapshot | null {
  try {
    const map = readSnapshotMap();
    const key = `${gate}:${payer}`;
    const j = map[key];
    if (j) {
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
    }
    // Fallback read from legacy single-slot snapshot key.
    const legacyRaw = localStorage.getItem(LS_CHAIN_SNAP_LEGACY);
    if (!legacyRaw) return null;
    const legacy = JSON.parse(legacyRaw) as RawChainSnapshot & { gate?: string; payer?: string };
    if (legacy.gate !== gate || legacy.payer !== payer) return null;
    return {
      gateState: {
        registered: Boolean(legacy.registered),
        exists: Boolean(legacy.exists),
        owner: legacy.owner ?? null,
        balanceLamports: BigInt(legacy.balanceLamports || '0'),
        rentExemptMin: BigInt(legacy.rentExemptMin || '8120000'),
        spendableLamports: BigInt(legacy.spendableLamports || '0'),
        nonce: BigInt(legacy.nonce || '0'),
        dataLen: Number(legacy.dataLen) || 0,
      },
      gasBalance: BigInt(legacy.gasBalance || '0'),
    };
  } catch {
    return null;
  }
}

export function saveChainSnapshot(gate: string, payer: string, gateState: GateChainState, gasBalance: bigint): void {
  try {
    const map = readSnapshotMap();
    const key = `${gate}:${payer}`;
    map[key] = {
      registered: gateState.registered,
      exists: gateState.exists,
      owner: gateState.owner,
      balanceLamports: gateState.balanceLamports.toString(),
      rentExemptMin: gateState.rentExemptMin.toString(),
      spendableLamports: gateState.spendableLamports.toString(),
      nonce: gateState.nonce.toString(),
      dataLen: gateState.dataLen,
      gasBalance: gasBalance.toString(),
      at: Date.now(),
    };
    const entries = Object.entries(map).sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0)).slice(0, MAX_SNAPSHOTS);
    localStorage.setItem(LS_CHAIN_SNAPS, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* ignore */
  }
}
