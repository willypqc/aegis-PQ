/** Multi-wallet store: every wallet has its own Falcon key, gas key and history. */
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
const OLD = {
  falcon: ['aegis_pq_falcon_v1', 'obsidian_pqc_falcon_v1'],
  gas: ['aegis_pq_gas_v1', 'obsidian_pqc_gas_v1'],
  history: ['aegis_pq_history_v1', 'obsidian_pqc_history_v1'],
};
const first = (keys: string[]) => keys.map((k) => localStorage.getItem(k)).find(Boolean) ?? null;

// Each tab remembers its own active wallet, so another tab cannot redirect writes.
let activeId: string | null = null;

function read(): Store {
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
  write(store); // old entries stay in place as a safety copy
  return store;
}

function write(store: Store): void {
  localStorage.setItem(KEY, JSON.stringify(store));
}

export function listWallets(): WalletRecord[] {
  return read().wallets;
}

export function activeWallet(): WalletRecord | null {
  const s = read();
  activeId ??= s.active;
  return s.wallets.find((w) => w.id === activeId) ?? s.wallets[0] ?? null;
}

export function updateActive(patch: Partial<WalletRecord>): void {
  const id = activeWallet()?.id;
  const s = read();
  const w = s.wallets.find((x) => x.id === id);
  if (!w) return;
  Object.assign(w, patch);
  write(s);
}

export function addWallet(data: Omit<WalletRecord, 'id' | 'history'>): void {
  const s = read();
  const id = crypto.randomUUID();
  s.wallets.push({ ...data, id, history: [] });
  s.active = id;
  write(s);
  activeId = id;
}

export function selectWallet(id: string): void {
  const s = read();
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
  // Also drop the pre-multi-wallet copy of this key.
  const old = first(OLD.falcon);
  const sameKey = old && JSON.parse(old).publicKey === JSON.parse(gone.falcon).publicKey;
  write(s);
  if (sameKey || !s.wallets.length) Object.values(OLD).flat().forEach((k) => localStorage.removeItem(k));
  activeId = s.active;
}
