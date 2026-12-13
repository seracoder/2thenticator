// Vault encryption: password -> KDF -> AES-256-GCM, everything via WebCrypto.
// KDFs: Argon2id (default for new vaults/backups, via hash-wasm) and PBKDF2-SHA256
// (older development vaults/backups, still readable and auto-upgraded on unlock).
import { argon2id } from 'hash-wasm';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Legacy PBKDF2 cost used by early development vaults. */
export const KDF_ITERATIONS = 600_000;

export type KdfParams =
  | { type: 'pbkdf2'; iterations: number }
  /** Argon2id; `m` is memory in KiB, `t` passes, `p` lanes. */
  | { type: 'argon2id'; m: number; t: number; p: number };

/** 64 MiB / 3 passes / 1 lane: ~0.3-0.6 s on a laptop, memory-hard against GPU cracking. */
export const DEFAULT_KDF: KdfParams = { type: 'argon2id', m: 65_536, t: 3, p: 1 };

/**
 * Validates KDF parameters read from a file so a corrupt or hostile vault/backup
 * can't make the extension allocate gigabytes or spin for minutes.
 */
export function validateKdf(raw: unknown): KdfParams {
  const k = raw as Partial<KdfParams> | null | undefined;
  if (k && k.type === 'pbkdf2') {
    const it = Number(k.iterations);
    if (Number.isInteger(it) && it >= 1_000 && it <= 20_000_000) return { type: 'pbkdf2', iterations: it };
  } else if (k && k.type === 'argon2id') {
    const { m, t, p } = k as { m: number; t: number; p: number };
    if (
      Number.isInteger(m) && m >= 8_192 && m <= 262_144 &&
      Number.isInteger(t) && t >= 1 && t <= 20 &&
      Number.isInteger(p) && p >= 1 && p <= 8
    ) {
      return { type: 'argon2id', m, t, p };
    }
  }
  throw new Error('Unsupported or unsafe key-derivation parameters');
}

export function describeKdf(kdf: KdfParams): string {
  return kdf.type === 'argon2id'
    ? `Argon2id (${Math.round(kdf.m / 1024)} MiB, ${kdf.t} passes)`
    : `PBKDF2-SHA256 (${kdf.iterations.toLocaleString('en-US')} iterations, legacy)`;
}

export function toB64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function fromB64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}

/** PBKDF2 (legacy signature kept for tests/back-compat). */
export async function deriveKey(
  password: string,
  salt: Uint8Array,
  iterations = KDF_ITERATIONS,
): Promise<CryptoKey> {
  return deriveKeyWithKdf(password, salt, { type: 'pbkdf2', iterations });
}

export async function deriveKeyWithKdf(password: string, salt: Uint8Array, kdf: KdfParams): Promise<CryptoKey> {
  const normalized = password.normalize('NFKC');
  if (kdf.type === 'argon2id') {
    const raw = await argon2id({
      password: normalized,
      salt,
      parallelism: kdf.p,
      iterations: kdf.t,
      memorySize: kdf.m,
      hashLength: 32,
      outputType: 'binary',
    });
    return crypto.subtle.importKey(
      'raw',
      raw as BufferSource,
      { name: 'AES-GCM', length: 256 },
      true, // extractable: the raw key is cached in chrome.storage.session
      ['encrypt', 'decrypt'],
    );
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(normalized) as BufferSource,
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: kdf.iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

export interface CipherBlob {
  iv: string;
  ct: string;
}

export async function encryptJson(key: CryptoKey, value: unknown): Promise<CipherBlob> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoder.encode(JSON.stringify(value)) as BufferSource,
  );
  return { iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}

export async function decryptJson<T>(key: CryptoKey, blob: CipherBlob): Promise<T> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(blob.iv) as BufferSource },
    key,
    fromB64(blob.ct) as BufferSource,
  );
  return JSON.parse(decoder.decode(plain)) as T;
}

export async function exportKeyB64(key: CryptoKey): Promise<string> {
  return toB64(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
}

export async function importKeyB64(b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', fromB64(b64) as BufferSource, { name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
}
