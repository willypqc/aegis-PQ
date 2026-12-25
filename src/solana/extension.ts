import { encodeBase58 } from '../crypto/encoding';

export interface WalletStandardAccount {
  address: string;
  publicKey: Uint8Array;
  chains?: readonly string[];
  features?: readonly string[];
}

export interface WalletStandardSignOutput {
  signedTransaction: Uint8Array;
}

export interface WalletStandardSendOutput {
  signature: Uint8Array;
}

export interface BrowserWalletProvider {
  name: string;
  kind: 'standard' | 'legacy';
  publicKey?: { toBase58(): string };
  connect(): Promise<{ publicKey: { toBase58(): string } }>;
  disconnect?(): Promise<void>;
  signWireTransaction?(wire: Uint8Array): Promise<Uint8Array>;
  signAndSendWireTransaction?(wire: Uint8Array): Promise<string>;
  signTransaction?(tx: unknown): Promise<{ serialize(): Uint8Array }>;
  signAndSendTransaction?(tx: unknown): Promise<{ signature: string }>;
}

interface StandardWallet {
  name?: string;
  accounts?: readonly WalletStandardAccount[];
  features?: Record<string, unknown>;
}

interface InjectedSolana {
  isPhantom?: boolean;
  isSolflare?: boolean;
  connect(): Promise<{ publicKey: { toBase58(): string } }>;
  disconnect?(): Promise<void>;
  signTransaction?(tx: unknown): Promise<{ serialize(): Uint8Array }>;
  signAndSendTransaction?(tx: unknown): Promise<{ signature: string }>;
  publicKey?: { toBase58(): string };
}

interface InjectedWindow {
  phantom?: { solana?: InjectedSolana };
  solflare?: InjectedSolana;
  solana?: InjectedSolana;
  navigator?: { wallets?: StandardWallet[] };
}

const standardWallets: StandardWallet[] = [];
let listenerInstalled = false;

function installWalletStandardListener(): void {
  if (listenerInstalled || typeof window === 'undefined') return;
  listenerInstalled = true;
  const register = (...wallets: StandardWallet[]) => {
    for (const w of wallets) {
      if (w && typeof w === 'object' && !standardWallets.includes(w)) {
        standardWallets.push(w);
      }
    }
  };
  window.addEventListener('wallet-standard:register-wallet', (ev: Event) => {
    const detail = (ev as CustomEvent<(api: { register: (...ws: StandardWallet[]) => void }) => void>).detail;
    if (typeof detail === 'function') {
      try {
        detail({ register });
      } catch {
        /* ignore malformed wallet */
      }
    }
  });
  try {
    window.dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: { register } }));
  } catch {
    /* ignore */
  }
}

function wrapStandardWallet(wallet: StandardWallet): BrowserWalletProvider | null {
  const features = wallet.features;
  if (!features) return null;
  const connectFeat = features['standard:connect'] as
    | { connect(): Promise<{ accounts: readonly WalletStandardAccount[] }> }
    | undefined;
  if (!connectFeat || typeof connectFeat.connect !== 'function') return null;

  const signFeat = features['solana:signTransaction'] as
    | { signTransaction(...inputs: { transaction: Uint8Array; account: WalletStandardAccount; chain?: string }[]): Promise<WalletStandardSignOutput[]> }
    | undefined;
  const sendFeat = features['solana:signAndSendTransaction'] as
    | { signAndSendTransaction(...inputs: { transaction: Uint8Array; account: WalletStandardAccount; chain?: string }[]): Promise<WalletStandardSendOutput[]> }
    | undefined;
  if (!signFeat && !sendFeat) return null;

  let currentAccount: WalletStandardAccount | null = wallet.accounts?.[0] ?? null;

  return {
    name: wallet.name || 'Solana Wallet',
    kind: 'standard',
    async connect() {
      const res = await connectFeat.connect();
      currentAccount = res.accounts?.[0] ?? wallet.accounts?.[0] ?? null;
      if (!currentAccount) throw new Error('No account returned by wallet.');
      const addr = currentAccount.address;
      return { publicKey: { toBase58: () => addr } };
    },
    disconnect:
      typeof (features['standard:disconnect'] as { disconnect?: () => Promise<void> } | undefined)?.disconnect ===
      'function'
        ? () => (features['standard:disconnect'] as { disconnect(): Promise<void> }).disconnect()
        : undefined,
    signWireTransaction: signFeat
      ? async (wire: Uint8Array) => {
          if (!currentAccount) throw new Error('Connect wallet first.');
          const [out] = await signFeat.signTransaction({
            transaction: wire,
            account: currentAccount,
            chain: 'solana:devnet',
          });
          if (!out?.signedTransaction) throw new Error('Wallet did not return a signed transaction.');
          return out.signedTransaction;
        }
      : undefined,
    signAndSendWireTransaction: sendFeat
      ? async (wire: Uint8Array) => {
          if (!currentAccount) throw new Error('Connect wallet first.');
          const [out] = await sendFeat.signAndSendTransaction({
            transaction: wire,
            account: currentAccount,
            chain: 'solana:devnet',
          });
          if (!out?.signature) throw new Error('Wallet did not return a transaction signature.');
          return encodeBase58(out.signature);
        }
      : undefined,
  };
}

export function detectBrowserWallet(): BrowserWalletProvider | null {
  if (typeof window === 'undefined') return null;
  installWalletStandardListener();

  for (const sw of standardWallets) {
    const wrapped = wrapStandardWallet(sw);
    if (wrapped) return wrapped;
  }

  const w = window as unknown as InjectedWindow;
  const legacyWrap = (p: InjectedSolana, name: string): BrowserWalletProvider => ({
    name,
    kind: 'legacy',
    publicKey: p.publicKey,
    connect: () => p.connect(),
    disconnect: p.disconnect?.bind(p),
    signTransaction: p.signTransaction?.bind(p),
    signAndSendTransaction: p.signAndSendTransaction?.bind(p),
  });

  if (w.phantom?.solana?.isPhantom) return legacyWrap(w.phantom.solana, 'Phantom');
  if (w.solflare?.isSolflare) return legacyWrap(w.solflare, 'Solflare');
  if (w.solana?.isPhantom) return legacyWrap(w.solana, 'Phantom');
  if (w.solana) return legacyWrap(w.solana, 'Solana Wallet');
  return null;
}
