import { loadStoredPrice, saveStoredPrice } from '../state/storage';

export interface PriceState {
  usd: number | null;
  at: number;
  source: string | null;
  failed: boolean;
}

const stored = loadStoredPrice();

export const price: PriceState = {
  usd: stored?.usd ?? null,
  at: stored?.at ?? 0,
  source: stored?.source ?? null,
  failed: false,
};

async function fetchJsonTimeout(url: string, ms = 8000): Promise<unknown> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

let priceInflight: Promise<void> | null = null;
let onPrice: (() => void) | null = null;

export function setPriceListener(fn: () => void): void {
  onPrice = fn;
}

export function refreshPrice(): Promise<void> {
  if (priceInflight) return priceInflight;
  priceInflight = (async () => {
    const sources: { name: string; url: string; pick: (j: unknown) => unknown }[] = [
      {
        name: 'Coinbase',
        url: 'https://api.coinbase.com/v2/prices/SOL-USD/spot',
        pick: (j) => asRecord(asRecord(j)?.data)?.amount,
      },
      {
        name: 'CoinGecko',
        url: 'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd',
        pick: (j) => asRecord(asRecord(j)?.solana)?.usd,
      },
      {
        name: 'Binance',
        url: 'https://api.binance.com/api/v3/ticker/price?symbol=SOLUSDT',
        pick: (j) => asRecord(j)?.price,
      },
    ];
    for (const src of sources) {
      try {
        const v = Number(src.pick(await fetchJsonTimeout(src.url)));
        if (Number.isFinite(v) && v > 0) {
          price.usd = v;
          price.at = Date.now();
          price.source = src.name;
          price.failed = false;
          saveStoredPrice(v, price.at, src.name);
          onPrice?.();
          return;
        }
      } catch {
        /* try the next source */
      }
    }
    price.failed = true;
    onPrice?.();
  })().finally(() => {
    priceInflight = null;
  });
  return priceInflight;
}

export function fmtUsd(v: number): string {
  if (v > 0 && v < 0.01) return '<$0.01';
  return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function usdValue(lamports: bigint): number | null {
  return price.usd === null ? null : (Number(lamports) / 1e9) * price.usd;
}

export function usdOfLamports(lamports: bigint): string {
  const v = usdValue(lamports);
  return v === null ? '--' : '≈ ' + fmtUsd(v) + ' USD';
}

export function usdShort(lamports: bigint): string {
  const v = usdValue(lamports);
  return v === null ? '' : '≈ ' + fmtUsd(v);
}
