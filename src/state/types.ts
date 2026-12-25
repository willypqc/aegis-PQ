import type { Address } from '@solana/kit';
import type { FalconKeypair } from '../crypto/falcon';
import type { LocalGasKey } from '../crypto/gas-key';
import type { BrowserWalletProvider } from '../solana/extension';
import type { GateChainState } from '../solana/rpc';

export interface HistoryEntry {
  kind: 'register' | 'transfer';
  signature: string;
  amountSol?: string;
  recipient?: string;
  nonce?: string;
  cu?: number | null;
  ts: number;
}

export type Tab = 'wallet' | 'activity' | 'security';
export type Sheet = 'none' | 'send' | 'receive' | 'fund' | 'wallets' | 'export' | 'rename' | 'remove' | 'lock' | 'rpc';
export type SendStage = 'form' | 'review' | 'signing' | 'simulating' | 'sending' | 'confirmed';

export interface SendResult {
  signature: string;
  amount: string;
  recipient: string;
  nonceFrom: string;
  nonceTo: string;
  cu: number | null;
}

export interface HomeMessage {
  kind: 'ok' | 'err' | 'warn';
  text: string;
}

export interface AppState {
  falcon: FalconKeypair | null;
  gate: Address | null;
  fingerprint: string;
  gasKey: LocalGasKey;
  feePayerMode: 'local' | 'extension';
  extProvider: BrowserWalletProvider | null;
  extAddress: Address | null;
  gateState: GateChainState;
  gasBalance: bigint;
  tab: Tab;
  sheet: Sheet;
  sendStage: SendStage;
  sendResult: SendResult | null;
  sendError: string | null;
  recipient: string;
  amount: string;
  pct: string | null;
  busy: string | null;
  homeMsg: HomeMessage | null;
  importOpen: boolean;
  importErr: string;
  importNeedsPassphrase: boolean;
  locked: boolean;
  lockErr: string;
  history: HistoryEntry[];
  synced: boolean;
}

export const EMPTY_GATE_STATE: GateChainState = {
  registered: false,
  exists: false,
  owner: null,
  balanceLamports: 0n,
  rentExemptMin: 8_120_000n,
  spendableLamports: 0n,
  nonce: 0n,
  dataLen: 0,
};
