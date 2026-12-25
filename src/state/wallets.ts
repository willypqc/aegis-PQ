/** Multi-wallet store with optional passphrase-encrypted persistence (PBKDF2-SHA256 + AES-256-GCM). */
import {
  createSessionCipher,
  encryptWithSessionCipher,
  isEncryptedEnvelope,
  unlockSessionCipher,
  type EncryptedEnvelope,
  type SessionCipher,
} from '../crypto/vault-crypto';
import type { HistoryEntry } from './types';

export interface WalletRecord {
  id: string;
  name: string;
  falcon: string; // backup JSON
  gas: string; // base64 seed
  history: HistoryEntry[];
  backedUp: boolean;
}

interface Store {
  active: string;
  wallets: WalletRecord[];
}

const KEY = 'aegis_pq_wallets_v1';
const ENC_KEY = 'aegis_pq_wallets_enc_v1';
const OLD = {
  falcon: ['aegis_pq_falcon_v1', 'obsidian_pqc_falcon_v1'],
  gas: ['aegis_pq_gas_v1', 'obsidian_pqc_gas_v1'],
  history: ['aegis_pq_history_v1', 'obsidian_pqc_history_v1'],
};
const PLAINTEXT_KEYS = [KEY, ...OLD.falcon, ...OLD.gas, ...OLD.history];

const first = (keys: string[]) => keys.map((k) => localStorage.getItem(k)).find(Boolean) ?? null;

function safePublicKey(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { publicKey?: unknown };
    return typeof parsed.publicKey === 'string' ? parsed.publicKey : null;
  } catch {
    return null;
  }
}

// Each tab remembers its own active wallet, so another tab cannot redirect writes.
let activeId: string | null = null;
// When encryption is enabled, the unlocked store and non-extractable CryptoKey live only in RAM.
let sessionCipher: SessionCipher | null = null;
let unlockedStore: Store | null = null;
let encryptQueue: Promise<void> = Promise.resolve();

function clearPlaintextKeys(): void {
  for (const k of PLAINTEXT_KEYS) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
}

export function isStoreEncrypted(): boolean {
  try {
    return Boolean(localStorage.getItem(ENC_KEY));
  } catch {
    return false;
  }
}

export function isStoreLocked(): boolean {
  return isStoreEncrypted() && !unlockedStore;
}

export function readEncryptedEnvelope(): EncryptedEnvelope | null {
  try {
    const raw = localStorage.getItem(ENC_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isEncryptedEnvelope(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function read(): Store {
  if (unlockedStore) return unlockedStore;
  if (isStoreEncrypted()) return { active: '', wallets: [] };

  const raw = localStorage.getItem(KEY);
  // A damaged store must throw, never be replaced by an empty one.
  if (raw) return JSON.parse(raw) as Store;
  const falcon = first(OLD.falcon);
  const gas = first(OLD.gas);
  if (!falcon || !gas) return { active: '', wallets: [] };
  let history: HistoryEntry[] = [];
  try {
    history = JSON.parse(first(OLD.history) ?? '[]') as HistoryEntry[];
  } catch {
    /* history is not key material */
  }
  const store: Store = {
    active: 'w1',
    wallets: [{ id: 'w1', name: 'Vault 1', falcon, gas, history, backedUp: false }],
  };
  write(store); // old entries stay in place as a safety copy until encryption or removal
  return store;
}

function scheduleEncryptedPersist(store: Store, cipher: SessionCipher): Promise<void> {
  const snapshot = JSON.stringify(store);
  encryptQueue = encryptQueue
    .catch(() => undefined)
    .then(async () => {
      const env = await encryptWithSessionCipher(snapshot, cipher);
      localStorage.setItem(ENC_KEY, JSON.stringify(env));
    });
  return encryptQueue;
}

function write(store: Store): void {
  if (sessionCipher) {
    unlockedStore = store;
    void scheduleEncryptedPersist(store, sessionCipher);
    return;
  }
  localStorage.setItem(KEY, JSON.stringify(store));
}

export async function flushEncryptedWrites(): Promise<void> {
  await encryptQueue;
}

export async function enableVaultLock(passphrase: string, iterations?: number): Promise<void> {
  const current = read();
  const cipher = await createSessionCipher(passphrase, iterations);
  const env = await encryptWithSessionCipher(JSON.stringify(current), cipher);
  localStorage.setItem(ENC_KEY, JSON.stringify(env));
  clearPlaintextKeys();
  sessionCipher = cipher;
  unlockedStore = current;
}

export async function unlockVaultStore(passphrase: string): Promise<void> {
  const env = readEncryptedEnvelope();
  if (!env) throw new Error('No encrypted vault found.');
  const { plaintext, cipher } = await unlockSessionCipher(env, passphrase);
  const parsed = JSON.parse(plaintext) as Store;
  if (!parsed || !Array.isArray(parsed.wallets)) {
    throw new Error('Encrypted vault data is corrupted.');
  }
  sessionCipher = cipher;
  unlockedStore = parsed;
  activeId = parsed.active || parsed.wallets[0]?.id || null;
}

export function lockVaultStore(): void {
  if (!isStoreEncrypted()) return;
  sessionCipher = null;
  unlockedStore = null;
  activeId = null;
}

export async function disableVaultLock(passphrase: string): Promise<void> {
  const env = readEncryptedEnvelope();
  if (!env) return;
  const { plaintext } = await unlockSessionCipher(env, passphrase);
  const parsed = JSON.parse(plaintext) as Store;
  if (!parsed || !Array.isArray(parsed.wallets)) {
    throw new Error('Encrypted vault data is corrupted.');
  }
  await encryptQueue;
  localStorage.setItem(KEY, JSON.stringify(parsed));
  localStorage.removeItem(ENC_KEY);
  sessionCipher = null;
  unlockedStore = null;
  activeId = parsed.active || parsed.wallets[0]?.id || null;
}

export function wipeAllVaultData(): void {
  sessionCipher = null;
  unlockedStore = null;
  activeId = null;
  clearPlaintextKeys();
  try {
    localStorage.removeItem(ENC_KEY);
  } catch {
    /* ignore */
  }
}

export function listWallets(): WalletRecord[] {
  return read().wallets;
}

export function activeWallet(): WalletRecord | null {
  const s = read();
  if (!s.wallets.length) return null;
  activeId ??= s.active;
  return s.wallets.find((w) => w.id === activeId) ?? s.wallets[0] ?? null;
}

export function updateActive(patch: Partial<WalletRecord>): void {
  const id = activeWallet()?.id;
  if (!id) return;
  const s = read();
  const w = s.wallets.find((x) => x.id === id);
  if (!w) return;
  Object.assign(w, patch);
  write(s);
}

export function addWallet(data: Omit<WalletRecord, 'id' | 'history'>): WalletRecord {
  const s = read();
  const id = crypto.randomUUID();
  const record: WalletRecord = { ...data, id, history: [] };
  s.wallets.push(record);
  s.active = id;
  write(s);
  activeId = id;
  return record;
}

export function selectWallet(id: string): void {
  const s = read();
  if (!s.wallets.some((w) => w.id === id)) return;
  s.active = id;
  write(s);
  activeId = id;
}

export function removeActiveWallet(): void {
  const gone = activeWallet();
  if (!gone) return;
  const s = read();
  s.wallets = s.wallets.filter((w) => w.id !== gone.id);
  s.active = s.wallets[0]?.id ?? '';
  // Guard JSON.parse so corrupted legacy entries can never throw during removal.
  const oldPk = safePublicKey(first(OLD.falcon));
  const gonePk = safePublicKey(gone.falcon);
  const sameKey = Boolean(oldPk && gonePk && oldPk === gonePk);
  write(s);
  if (!sessionCipher && (sameKey || !s.wallets.length)) {
    Object.values(OLD).flat().forEach((k) => localStorage.removeItem(k));
  }
  activeId = s.active || null;
}
