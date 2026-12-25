import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toBase64 } from '../src/crypto/encoding';
import { generateFalconKeypair } from '../src/crypto/falcon';
import { generateLocalGasKey } from '../src/crypto/gas-key';
import { MIN_PBKDF2_ITERATIONS } from '../src/crypto/vault-crypto';
import { EMPTY_GATE_STATE } from '../src/state/types';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
  };
}

let storageMod: typeof import('../src/state/storage');
let walletsMod: typeof import('../src/state/wallets');

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('localStorage', createMemoryStorage());
  walletsMod = await import('../src/state/wallets');
  storageMod = await import('../src/state/storage');
});

describe('storage & wallets', () => {
  it('migrates legacy gas key cleanly when creating first vault', () => {
    const legacyGas = generateLocalGasKey();
    localStorage.setItem('obsidian_pqc_gas_v1', toBase64(legacyGas.seed));

    const kp = generateFalconKeypair();
    storageMod.saveFalcon(kp);
    expect(walletsMod.listWallets().length).toBe(1);
    expect(walletsMod.activeWallet()?.gas).toBe(toBase64(legacyGas.seed));
    expect(localStorage.getItem('aegis_pq_gas_v1')).toBe(toBase64(legacyGas.seed));
  });

  it('rejects mismatched keypair and Ed25519 keys on backup import', () => {
    const a = generateFalconKeypair();
    const b = generateFalconKeypair();
    const badJson = JSON.stringify({
      publicKey: toBase64(a.publicKey),
      secretKey: toBase64(b.secretKey),
    });
    expect(() => storageMod.parseFalconBackup(badJson)).toThrow('do not match');

    const edJson = JSON.stringify({
      publicKey: toBase64(new Uint8Array(32)),
      secretKey: toBase64(new Uint8Array(64)),
    });
    expect(() => storageMod.parseFalconBackup(edJson)).toThrow('Ed25519');
  });

  it('exports and imports passphrase-encrypted backups including optional gas seed', async () => {
    const gas = storageMod.loadOrCreateGasKey();
    const kp = generateFalconKeypair();
    storageMod.saveFalcon(kp);

    const enc = await storageMod.exportEncryptedBackup('strong-pass', true, MIN_PBKDF2_ITERATIONS);
    expect(storageMod.isEncryptedBackupText(enc)).toBe(true);
    expect(() => storageMod.parseFalconBackup(enc)).toThrow('encrypted');

    const parsed = await storageMod.parseFalconBackupWithPassphrase(enc, 'strong-pass');
    expect(parsed.publicKey).toEqual(kp.publicKey);
    expect(parsed.secretKey).toEqual(kp.secretKey);
    expect(parsed.gasSeed).toBe(toBase64(gas.seed));
  });

  it('encrypts entire store on lock, wipes plaintext keys, and unlocks properly', async () => {
    storageMod.loadOrCreateGasKey();
    const kp = generateFalconKeypair();
    storageMod.saveFalcon(kp);

    await walletsMod.enableVaultLock('vault-pass-123', MIN_PBKDF2_ITERATIONS);
    expect(walletsMod.isStoreEncrypted()).toBe(true);
    expect(localStorage.getItem('aegis_pq_wallets_v1')).toBeNull();
    expect(localStorage.getItem('aegis_pq_gas_v1')).toBeNull();
    expect(localStorage.getItem('aegis_pq_wallets_enc_v1')).toBeTruthy();

    walletsMod.lockVaultStore();
    expect(walletsMod.isStoreLocked()).toBe(true);
    expect(storageMod.loadFalcon()).toBeNull();

    await expect(walletsMod.unlockVaultStore('wrong-pass')).rejects.toThrow('Wrong passphrase');
    await walletsMod.unlockVaultStore('vault-pass-123');
    expect(walletsMod.isStoreLocked()).toBe(false);
    expect(storageMod.loadFalcon()?.publicKey).toEqual(kp.publicKey);

    await walletsMod.disableVaultLock('vault-pass-123');
    expect(walletsMod.isStoreEncrypted()).toBe(false);
    expect(localStorage.getItem('aegis_pq_wallets_v1')).toBeTruthy();
  });

  it('survives corrupted legacy falcon entry when removing active wallet', () => {
    storageMod.loadOrCreateGasKey();
    storageMod.saveFalcon(generateFalconKeypair());
    localStorage.setItem('aegis_pq_falcon_v1', '{not-valid-json');
    expect(() => walletsMod.removeActiveWallet()).not.toThrow();
    expect(walletsMod.listWallets().length).toBe(0);
  });

  it('stores chain snapshots independently per vault and payer', () => {
    const s1 = { ...EMPTY_GATE_STATE, registered: true, balanceLamports: 1_000_000_000n, nonce: 2n };
    const s2 = { ...EMPTY_GATE_STATE, registered: false, balanceLamports: 0n, nonce: 0n };
    storageMod.saveChainSnapshot('gateA', 'payer1', s1, 50_000_000n);
    storageMod.saveChainSnapshot('gateB', 'payer2', s2, 10_000_000n);

    expect(storageMod.loadChainSnapshot('gateA', 'payer1')?.gateState.nonce).toBe(2n);
    expect(storageMod.loadChainSnapshot('gateA', 'payer1')?.gasBalance).toBe(50_000_000n);
    expect(storageMod.loadChainSnapshot('gateB', 'payer2')?.gateState.registered).toBe(false);
  });
});
