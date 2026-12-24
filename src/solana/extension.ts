export interface BrowserWalletProvider {
  name: string;
  publicKey?: { toBase58(): string };
  connect(): Promise<{ publicKey: { toBase58(): string } }>;
  disconnect?(): Promise<void>;
  signTransaction?(tx: unknown): Promise<{ serialize(): Uint8Array }>;
  signAndSendTransaction?(tx: unknown): Promise<{ signature: string }>;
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
}

export function detectBrowserWallet(): BrowserWalletProvider | null {
  const w = window as unknown as InjectedWindow;
  if (w.phantom?.solana?.isPhantom) return Object.assign(w.phantom.solana, { name: 'Phantom' });
  if (w.solflare?.isSolflare) return Object.assign(w.solflare, { name: 'Solflare' });
  if (w.solana?.isPhantom) return Object.assign(w.solana, { name: 'Phantom' });
  if (w.solana) return Object.assign(w.solana, { name: 'Solana Wallet' });
  return null;
}
