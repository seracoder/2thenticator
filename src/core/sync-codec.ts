// A sync snapshot = the whole vault content, compressed, then encrypted with the vault key:
//   JSON(entries + tombstones) -> gzip -> AES-256-GCM(iv, AAD = vaultId|salt) -> base64
// The browser's sync service only ever sees this ciphertext plus the small plaintext `meta`
// (vault id, KDF parameters, salt, revision, timestamp) a new device needs to derive the key.
import { gunzip, gzip } from '../lib/gzip';
import { fromB64, randomBytes, toB64, validateKdf, type KdfParams } from './crypto';
import { sanitizeEntry, type Entry } from './entries';
import type { SyncData } from './sync-merge';

export interface SyncMeta {
  v: 1;
  vaultId: string;
  /** Generation id: the chunk keys of this snapshot. A new snapshot = a new generation. */
  gen: string;
  /** Number of payload chunks and total payload length (to detect a torn read). */
  n: number;
  len: number;
  kdf: KdfParams;
  salt: string;
  iv: string;
  rev: number;
  updatedAt: number;
  writer: string;
}

export interface Snapshot {
  meta: SyncMeta;
  /** base64 of the encrypted, compressed vault content. */
  payload: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

const aad = (vaultId: string, salt: string) => enc.encode(`2thenticator-sync-v1|${vaultId}|${salt}`) as BufferSource;

export function newGeneration(): string {
  return toB64(randomBytes(6)).replace(/[^A-Za-z0-9]/g, 'x');
}

export class SyncDecryptError extends Error {
  constructor() {
    super('Could not decrypt the synced data (wrong password, or the data was replaced)');
    this.name = 'SyncDecryptError';
  }
}

export async function encodeSnapshot(
  key: CryptoKey,
  info: { vaultId: string; kdf: KdfParams; salt: string; writer: string; rev: number },
  data: SyncData,
): Promise<Snapshot> {
  const iv = randomBytes(12);
  const packed = await gzip(enc.encode(JSON.stringify({ v: 1, entries: data.entries, tombstones: data.tombstones })));
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad(info.vaultId, info.salt) }, key, packed as BufferSource),
  );
  const payload = toB64(sealed);
  return {
    payload,
    meta: {
      v: 1,
      vaultId: info.vaultId,
      gen: newGeneration(),
      n: 0, // filled in by the transport when it chunks
      len: payload.length,
      kdf: info.kdf,
      salt: info.salt,
      iv: toB64(iv),
      rev: info.rev,
      updatedAt: Date.now(),
      writer: info.writer,
    },
  };
}

/** Validates the (untrusted) meta that came from the browser's sync storage. */
export function validateMeta(raw: unknown): SyncMeta {
  const m = raw as Partial<SyncMeta> | null;
  if (
    !m || typeof m !== 'object' || m.v !== 1 ||
    typeof m.vaultId !== 'string' || typeof m.gen !== 'string' || typeof m.salt !== 'string' || typeof m.iv !== 'string' ||
    typeof m.writer !== 'string' || !Number.isInteger(m.n) || !Number.isInteger(m.len) ||
    !Number.isFinite(m.rev) || !Number.isFinite(m.updatedAt)
  ) {
    throw new Error('Unrecognised sync data');
  }
  return { ...(m as SyncMeta), kdf: validateKdf(m.kdf) };
}

export async function decodeSnapshot(key: CryptoKey, snapshot: Snapshot): Promise<SyncData> {
  const { meta } = snapshot;
  let packed: Uint8Array;
  try {
    packed = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(meta.iv) as BufferSource, additionalData: aad(meta.vaultId, meta.salt) },
        key,
        fromB64(snapshot.payload) as BufferSource,
      ),
    );
  } catch {
    throw new SyncDecryptError();
  }
  const json = JSON.parse(dec.decode(await gunzip(packed))) as Partial<SyncData> & { v?: number };
  if (json.v !== 1 || !Array.isArray(json.entries)) throw new Error('Unrecognised sync payload');
  const entries = (json.entries as unknown[]).map(sanitizeEntry).filter((e): e is Entry => e !== null);
  const tombstones = (Array.isArray(json.tombstones) ? json.tombstones : []).filter(
    (t): t is { id: string; at: number } => !!t && typeof t.id === 'string' && Number.isFinite(t.at),
  );
  return { entries, tombstones };
}
