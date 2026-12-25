import { fromBase64, toBase64 } from './encoding';

export const ENCRYPTED_FORMAT = 'aegis-pq-encrypted-v1';
export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
export const MIN_PBKDF2_ITERATIONS = 100_000;
export const MAX_PBKDF2_ITERATIONS = 2_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

export interface EncryptedEnvelope {
  format: typeof ENCRYPTED_FORMAT;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  salt: string;
  iv: string;
  ciphertext: string;
}

const textEnc = new TextEncoder();
const textDec = new TextDecoder();

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function wipeBytes(bytes: Uint8Array | null | undefined): void {
  if (bytes) bytes.fill(0);
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<EncryptedEnvelope>;
  return (
    v.format === ENCRYPTED_FORMAT &&
    v.kdf === 'PBKDF2-SHA256' &&
    v.cipher === 'AES-256-GCM' &&
    typeof v.iterations === 'number' &&
    typeof v.salt === 'string' &&
    typeof v.iv === 'string' &&
    typeof v.ciphertext === 'string'
  );
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', textEnc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      iterations,
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptString(
  plaintext: string,
  passphrase: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
): Promise<EncryptedEnvelope> {
  if (passphrase.length < 6) {
    throw new Error('Passphrase must be at least 6 characters.');
  }
  if (!Number.isInteger(iterations) || iterations < MIN_PBKDF2_ITERATIONS || iterations > MAX_PBKDF2_ITERATIONS) {
    throw new Error('Invalid KDF iteration count.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveAesKey(passphrase, salt, iterations);
  const plainBytes = textEnc.encode(plaintext);
  try {
    const ctBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(plainBytes));
    return {
      format: ENCRYPTED_FORMAT,
      kdf: 'PBKDF2-SHA256',
      iterations,
      cipher: 'AES-256-GCM',
      salt: toBase64(salt),
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(ctBuf)),
    };
  } finally {
    wipeBytes(plainBytes);
  }
}

export async function decryptString(envelope: EncryptedEnvelope, passphrase: string): Promise<string> {
  if (!isEncryptedEnvelope(envelope)) {
    throw new Error('Invalid encrypted envelope format.');
  }
  if (
    !Number.isInteger(envelope.iterations) ||
    envelope.iterations < MIN_PBKDF2_ITERATIONS ||
    envelope.iterations > MAX_PBKDF2_ITERATIONS
  ) {
    throw new Error('Unsupported or unsafe encryption parameters.');
  }
  if (!passphrase) {
    throw new Error('Enter your passphrase to decrypt.');
  }
  const salt = fromBase64(envelope.salt);
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  if (salt.length < 16 || iv.length !== IV_BYTES || ciphertext.length < 16) {
    throw new Error('Encrypted data is corrupted.');
  }
  const key = await deriveAesKey(passphrase, salt, envelope.iterations);
  try {
    const ptBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(ciphertext));
    return textDec.decode(new Uint8Array(ptBuf));
  } catch {
    throw new Error('Wrong passphrase or corrupted encrypted data.');
  }
}

export interface SessionCipher {
  readonly key: CryptoKey;
  readonly salt: Uint8Array;
  readonly iterations: number;
}

export async function createSessionCipher(
  passphrase: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
): Promise<SessionCipher> {
  if (passphrase.length < 6) {
    throw new Error('Passphrase must be at least 6 characters.');
  }
  if (!Number.isInteger(iterations) || iterations < MIN_PBKDF2_ITERATIONS || iterations > MAX_PBKDF2_ITERATIONS) {
    throw new Error('Invalid KDF iteration count.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const key = await deriveAesKey(passphrase, salt, iterations);
  return { key, salt, iterations };
}

export async function encryptWithSessionCipher(plaintext: string, cipher: SessionCipher): Promise<EncryptedEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plainBytes = textEnc.encode(plaintext);
  try {
    const ctBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      cipher.key,
      toArrayBuffer(plainBytes),
    );
    return {
      format: ENCRYPTED_FORMAT,
      kdf: 'PBKDF2-SHA256',
      iterations: cipher.iterations,
      cipher: 'AES-256-GCM',
      salt: toBase64(cipher.salt),
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(ctBuf)),
    };
  } finally {
    wipeBytes(plainBytes);
  }
}

export async function unlockSessionCipher(
  envelope: EncryptedEnvelope,
  passphrase: string,
): Promise<{ plaintext: string; cipher: SessionCipher }> {
  if (!isEncryptedEnvelope(envelope)) {
    throw new Error('Invalid encrypted envelope format.');
  }
  if (
    !Number.isInteger(envelope.iterations) ||
    envelope.iterations < MIN_PBKDF2_ITERATIONS ||
    envelope.iterations > MAX_PBKDF2_ITERATIONS
  ) {
    throw new Error('Unsupported or unsafe encryption parameters.');
  }
  if (!passphrase) {
    throw new Error('Enter your passphrase to unlock.');
  }
  const salt = fromBase64(envelope.salt);
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  if (salt.length < 16 || iv.length !== IV_BYTES || ciphertext.length < 16) {
    throw new Error('Encrypted data is corrupted.');
  }
  const key = await deriveAesKey(passphrase, salt, envelope.iterations);
  try {
    const ptBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(ciphertext));
    return {
      plaintext: textDec.decode(new Uint8Array(ptBuf)),
      cipher: { key, salt, iterations: envelope.iterations },
    };
  } catch {
    throw new Error('Wrong passphrase or corrupted encrypted data.');
  }
}
