// Decryption of password-protected exports from other authenticators. Each function takes the
// file text + password and returns the *plaintext* export text, which the regular importers
// then parse. Formats follow the published specs / reference implementations:
//   Aegis   - docs/vault.md + docs/decrypt.py (scrypt password slot -> AES-GCM master key)
//   2FAS    - PBKDF2-SHA256 (10 000 it.) + AES-GCM, "data:salt:iv" base64 in servicesEncrypted
//   Proton  - Argon2id (19 MiB, t=2, p=1) + AES-GCM, AAD "proton.authenticator.export.v1"
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { argon2id } from 'hash-wasm';
import { fromB64 } from './crypto';

export class WrongPasswordError extends Error {
  constructor() {
    super('Wrong password (or the file is damaged)');
    this.name = 'WrongPasswordError';
  }
}

const utf8 = new TextEncoder();
const dec = new TextDecoder();

function fromHex(hex: string): Uint8Array {
  if (!/^([0-9a-f]{2})*$/i.test(hex)) throw new Error('Invalid hex in export file');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function aesGcmDecrypt(
  keyBytes: Uint8Array,
  iv: Uint8Array,
  ctWithTag: Uint8Array,
  aad?: Uint8Array,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', keyBytes as BufferSource, 'AES-GCM', false, ['decrypt']);
  try {
    const params: AesGcmParams = { name: 'AES-GCM', iv: iv as BufferSource };
    if (aad) params.additionalData = aad as BufferSource;
    return new Uint8Array(await crypto.subtle.decrypt(params, key, ctWithTag as BufferSource));
  } catch {
    throw new WrongPasswordError();
  }
}

// ---------------------------------------------------------------- Aegis

interface AegisSlot {
  type: number;
  key: string;
  key_params: { nonce: string; tag: string };
  n: number;
  r: number;
  p: number;
  salt: string;
}
interface AegisVault {
  header: { slots: AegisSlot[] | null; params: { nonce: string; tag: string } | null };
  db: string | object;
}

export function isAegisEncrypted(json: unknown): boolean {
  const v = json as Partial<AegisVault> | null;
  return !!v && typeof v === 'object' && typeof v.db === 'string' && Array.isArray(v.header?.slots);
}

export async function decryptAegis(text: string, password: string): Promise<string> {
  const vault = JSON.parse(text) as AegisVault;
  const slots = (vault.header.slots ?? []).filter((s) => s.type === 1);
  const params = vault.header.params;
  if (!slots.length || !params || typeof vault.db !== 'string') {
    throw new Error('This Aegis vault has no password slot');
  }
  const pw = utf8.encode(password);
  let master: Uint8Array | null = null;
  for (const slot of slots) {
    // Bound scrypt cost so a hostile file can't exhaust memory (Aegis default: N=32768, r=8, p=1).
    if (!(slot.n >= 2 && slot.n <= 262_144 && (slot.n & (slot.n - 1)) === 0 && slot.r >= 1 && slot.r <= 16 && slot.p >= 1 && slot.p <= 4)) {
      continue;
    }
    const derived = await scryptAsync(pw, fromHex(slot.salt), { N: slot.n, r: slot.r, p: slot.p, dkLen: 32 });
    try {
      master = await aesGcmDecrypt(
        derived,
        fromHex(slot.key_params.nonce),
        concat(fromHex(slot.key), fromHex(slot.key_params.tag)),
      );
      break;
    } catch (e) {
      if (!(e instanceof WrongPasswordError)) throw e;
    }
  }
  if (!master) throw new WrongPasswordError();
  const db = await aesGcmDecrypt(master, fromHex(params.nonce), concat(fromB64(vault.db), fromHex(params.tag)));
  return JSON.stringify({ db: JSON.parse(dec.decode(db)) });
}

// ---------------------------------------------------------------- 2FAS

export function is2fasEncrypted(json: unknown): boolean {
  const v = json as { servicesEncrypted?: unknown } | null;
  return !!v && typeof v === 'object' && typeof v.servicesEncrypted === 'string' && v.servicesEncrypted.length > 0;
}

export async function decrypt2fas(text: string, password: string): Promise<string> {
  const json = JSON.parse(text) as { servicesEncrypted: string; groups?: unknown };
  const parts = json.servicesEncrypted.split(':');
  if (parts.length < 3) throw new Error('Unexpected 2FAS encrypted format');
  const [data, salt, iv] = [fromB64(parts[0]!), fromB64(parts[1]!), fromB64(parts[2]!)];
  const material = await crypto.subtle.importKey('raw', utf8.encode(password) as BufferSource, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 10_000, hash: 'SHA-256' },
    material,
    256,
  );
  const plain = await aesGcmDecrypt(new Uint8Array(bits), iv, data);
  return JSON.stringify({ services: JSON.parse(dec.decode(plain)), groups: json.groups });
}

// ---------------------------------------------------------------- Proton Authenticator

export function isProtonEncrypted(json: unknown): boolean {
  const v = json as { salt?: unknown; content?: unknown } | null;
  return !!v && typeof v === 'object' && typeof v.salt === 'string' && typeof v.content === 'string';
}

export async function decryptProton(text: string, password: string): Promise<string> {
  const json = JSON.parse(text) as { version?: number; salt: string; content: string };
  if (json.version !== undefined && json.version !== 1) throw new Error(`Unsupported Proton export version ${json.version}`);
  const content = fromB64(json.content);
  const key = await argon2id({
    password,
    salt: fromB64(json.salt),
    parallelism: 1,
    iterations: 2,
    memorySize: 19 * 1024,
    hashLength: 32,
    outputType: 'binary',
  });
  const plain = await aesGcmDecrypt(
    key,
    content.subarray(0, 12),
    content.subarray(12),
    utf8.encode('proton.authenticator.export.v1'),
  );
  return dec.decode(plain);
}
