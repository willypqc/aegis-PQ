import { LAMPORTS_PER_SOL } from '../solana/constants';

export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function fmtSol(lamports: bigint, minDec = 2, maxDec = 4): string {
  const neg = lamports < 0n;
  const abs = neg ? -lamports : lamports;
  const whole = abs / LAMPORTS_PER_SOL;
  let frac = (abs % LAMPORTS_PER_SOL).toString().padStart(9, '0').slice(0, maxDec).replace(/0+$/, '');
  while (frac.length < minDec) frac += '0';
  const w = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${w}.${frac}`;
}

export function solInputStr(lamports: bigint): string {
  const whole = lamports / LAMPORTS_PER_SOL;
  const frac = (lamports % LAMPORTS_PER_SOL).toString().padStart(9, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole.toString();
}

export function parseSol(s: string): bigint | null {
  const t = s.trim();
  if (!/^\d*(\.\d{0,9})?$/.test(t) || t === '' || t === '.') return null;
  const [w, f = ''] = t.split('.');
  return BigInt(w || '0') * LAMPORTS_PER_SOL + BigInt((f + '000000000').slice(0, 9));
}

export function parseSolAmountStr(s: string): bigint | null {
  const t = (s || '').replace(/,/g, '').trim();
  if (!/^\d*(\.\d+)?$/.test(t) || t === '' || t === '.') return null;
  const [w, f = ''] = t.split('.');
  return BigInt(w || '0') * LAMPORTS_PER_SOL + BigInt((f + '000000000').slice(0, 9));
}

export function relTime(ts: number): string {
  const d = Math.max(0, Date.now() - ts);
  const m = Math.floor(d / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
