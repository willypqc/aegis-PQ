import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateRpcUrl } from '../src/solana/constants';
import { RpcResponseError, friendlyChainError, rpcCall, simulateWireTransaction } from '../src/solana/rpc';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('rpc', () => {
  it('validates RPC URLs and blocks insecure remote http', () => {
    expect(validateRpcUrl('https://api.devnet.solana.com/')).toBe('https://api.devnet.solana.com');
    expect(validateRpcUrl('http://127.0.0.1:8899')).toBe('http://127.0.0.1:8899');
    expect(validateRpcUrl('http://localhost:8899/')).toBe('http://localhost:8899');
    expect(() => validateRpcUrl('http://evil.example.com')).toThrow('https://');
    expect(() => validateRpcUrl('javascript:alert(1)')).toThrow('https://');
    expect(() => validateRpcUrl('not a url')).toThrow('valid RPC URL');
  });

  it('does NOT retry deterministic JSON-RPC errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'Invalid params' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(rpcCall('getBalance', ['bad'], { endpoints: ['https://rpc-1.example'] })).rejects.toBeInstanceOf(
      RpcResponseError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries HTTP 429 and fails over to secondary RPC endpoint', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ jsonrpc: '2.0', id: 2, result: { value: 1234 } }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const res = await rpcCall<{ value: number }>('getBalance', ['ok'], {
      endpoints: ['https://rpc-1.example', 'https://rpc-2.example'],
    });
    expect(res.value).toBe(1234);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://rpc-1.example');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://rpc-2.example');
  });

  it('parses simulateTransaction results and friendly error messages', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        jsonrpc: '2.0',
        id: 1,
        result: { value: { err: null, logs: ['Program success'], unitsConsumed: 12345 } },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const sim = await simulateWireTransaction(new Uint8Array([1, 2, 3]), true);
    expect(sim).toEqual({ ok: true, err: null, logs: ['Program success'], unitsConsumed: 12345 });

    expect(friendlyChainError('custom program error: 0x1772')).toContain('0 SOL vault balance');
    expect(friendlyChainError('Blockhash not found')).toContain('expired');
    expect(friendlyChainError('AccountNotFound')).toContain('fee payer');
  });
});
