import { describe, expect, it } from 'vitest';
import {
  ENCRYPTED_FORMAT,
  MIN_PBKDF2_ITERATIONS,
  createSessionCipher,
  decryptString,
  encryptString,
  encryptWithSessionCipher,
  isEncryptedEnvelope,
  unlockSessionCipher,
  wipeBytes,
} from '../src/crypto/vault-crypto';

describe('vault-crypto', () => {
  it('encrypts and decrypts with PBKDF2-SHA256 + AES-256-GCM', async () => {
    const secret = JSON.stringify({ hello: 'aegis-pq' });
    const env = await encryptString(secret, 'correct horse battery staple', MIN_PBKDF2_ITERATIONS);
    expect(isEncryptedEnvelope(env)).toBe(true);
    expect(env.format).toBe(ENCRYPTED_FORMAT);
    expect(env.ciphertext).not.toContain('aegis-pq');

    const pt = await decryptString(env, 'correct horse battery staple');
    expect(pt).toBe(secret);
  });

  it('fails with wrong passphrase and tampered ciphertext', async () => {
    const env = await encryptString('secret-payload', 'my-passphrase', MIN_PBKDF2_ITERATIONS);
    await expect(decryptString(env, 'wrong-passphrase')).rejects.toThrow('Wrong passphrase');

    const tampered = { ...env, ciphertext: env.ciphertext.slice(0, -2) + 'AA' };
    await expect(decryptString(tampered, 'my-passphrase')).rejects.toThrow();
  });

  it('rejects short passphrases and downgraded iteration counts', async () => {
    await expect(encryptString('abc', '12345', MIN_PBKDF2_ITERATIONS)).rejects.toThrow('at least 6');
    await expect(encryptString('abc', '123456', 1000)).rejects.toThrow('Invalid KDF iteration count');

    const env = await encryptString('abc', '123456', MIN_PBKDF2_ITERATIONS);
    await expect(decryptString({ ...env, iterations: 1000 }, '123456')).rejects.toThrow('unsafe');
  });

  it('re-encrypts with fresh random IVs using SessionCipher', async () => {
    const cipher = await createSessionCipher('session-pass', MIN_PBKDF2_ITERATIONS);
    const e1 = await encryptWithSessionCipher('state-1', cipher);
    const e2 = await encryptWithSessionCipher('state-2', cipher);
    expect(e1.iv).not.toBe(e2.iv);

    const u = await unlockSessionCipher(e2, 'session-pass');
    expect(u.plaintext).toBe('state-2');
  });

  it('zeroes buffers with wipeBytes', () => {
    const buf = new Uint8Array([1, 2, 3, 4]);
    wipeBytes(buf);
    expect(buf).toEqual(new Uint8Array([0, 0, 0, 0]));
  });
});
