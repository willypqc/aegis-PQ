import { describe, expect, it } from 'vitest';
import { esc, fmtSol, parseSol, parseSolAmountStr, relTime, solInputStr } from '../src/ui/format';

describe('format', () => {
  it('escapes HTML special characters', () => {
    expect(esc(`<img src="x" onerror='y'>&`)).toBe(`&lt;img src=&quot;x&quot; onerror='y'&gt;&amp;`);
  });

  it('formats and parses SOL lamports accurately', () => {
    expect(fmtSol(1_500_000_000n, 2, 4)).toBe('1.50');
    expect(fmtSol(1_234_500_000n, 2, 4)).toBe('1.2345');
    expect(fmtSol(1_000_000_000_000n, 2, 4)).toBe('1,000.00');
    expect(solInputStr(1_250_000_000n)).toBe('1.25');
    expect(parseSol('1.25')).toBe(1_250_000_000n);
    expect(parseSol('.5')).toBe(500_000_000n);
    expect(parseSol('')).toBeNull();
    expect(parseSol('.')).toBeNull();
    expect(parseSol('1.1234567890')).toBeNull();
    expect(parseSolAmountStr('1,234.5')).toBe(1_234_500_000_000n);
  });

  it('formats relative times', () => {
    const now = Date.now();
    expect(relTime(now - 10_000)).toBe('Just now');
    expect(relTime(now - 5 * 60_000)).toBe('5m ago');
    expect(relTime(now - 3 * 3_600_000)).toBe('3h ago');
  });
});
