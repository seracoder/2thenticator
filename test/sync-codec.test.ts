import { describe, expect, it } from 'vitest';
import { decodeSnapshot, encodeSnapshot, SyncDecryptError, validateMeta } from '../src/core/sync-codec';
import { deriveKeyWithKdf, encryptJson, randomBytes, toB64 } from '../src/core/crypto';
import { gunzip, gzip } from '../src/lib/gzip';
import { TEST_KDF, makeTestEntry as e } from './helpers/sync-fakes';

const key = (pw: string, salt = new Uint8Array(16).fill(3)) => deriveKeyWithKdf(pw, salt, TEST_KDF);
const info = { vaultId: 'v1', kdf: TEST_KDF, salt: toB64(new Uint8Array(16).fill(3)), writer: 'dev', rev: 1 };

describe('sync snapshot codec', () => {
  it('round-trips entries and tombstones, and never exposes them in the payload', async () => {
    const k = await key('pw');
    const snap = await encodeSnapshot(k, info, { entries: [e('SecretIssuer', 1)], tombstones: [{ id: 'x', at: 2 }] });
    expect(atob(snap.payload)).not.toContain('SecretIssuer');
    expect(JSON.stringify(snap.meta)).not.toContain('SecretIssuer');
    const back = await decodeSnapshot(k, snap);
    expect(back.entries[0]).toMatchObject({ issuer: 'SecretIssuer' });
    expect(back.tombstones).toEqual([{ id: 'x', at: 2 }]);
  });

  it('rejects a wrong key', async () => {
    const snap = await encodeSnapshot(await key('right'), info, { entries: [], tombstones: [] });
    await expect(decodeSnapshot(await key('wrong'), snap)).rejects.toBeInstanceOf(SyncDecryptError);
  });

  it('binds the ciphertext to the vault id and salt (no swapping snapshots between vaults)', async () => {
    const k = await key('pw');
    const snap = await encodeSnapshot(k, info, { entries: [e('A', 1)], tombstones: [] });
    await expect(decodeSnapshot(k, { ...snap, meta: { ...snap.meta, vaultId: 'other' } })).rejects.toBeInstanceOf(SyncDecryptError);
    await expect(decodeSnapshot(k, { ...snap, meta: { ...snap.meta, salt: toB64(randomBytes(16)) } })).rejects.toBeInstanceOf(SyncDecryptError);
  });

  it('compresses: 300 typical entries fit well inside the 100 KB sync quota', async () => {
    const k = await key('pw');
    const entries = Array.from({ length: 300 }, (_, i) => e(`Service${i}`, i, { id: crypto.randomUUID(), secret: toB64(randomBytes(20)).replace(/[^A-Z2-7]/gi, 'A').toUpperCase() }));
    const snap = await encodeSnapshot(k, info, { entries, tombstones: [] });
    expect(snap.payload.length).toBeLessThan(60_000);
  });

  it('refuses a decompression bomb', async () => {
    const k = await key('pw');
    const bomb = await gzip(new Uint8Array(40 * 1024 * 1024)); // 40 MB of zeros -> a few KB
    expect(bomb.length).toBeLessThan(100_000);
    const iv = randomBytes(12);
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: new TextEncoder().encode(`2thenticator-sync-v1|v1|${info.salt}`) as BufferSource }, k, bomb as BufferSource));
    const snap = { payload: toB64(sealed), meta: { v: 1 as const, vaultId: 'v1', gen: 'g', n: 1, len: 1, kdf: TEST_KDF, salt: info.salt, iv: toB64(iv), rev: 1, updatedAt: 1, writer: 'd' } };
    await expect(decodeSnapshot(k, snap)).rejects.toThrow(/larger than allowed/);
    await expect(gunzip(bomb, 1024)).rejects.toThrow(/larger than allowed/);
  });

  it('validates untrusted meta, including KDF bounds', () => {
    const ok = { v: 1, vaultId: 'v', gen: 'g', n: 1, len: 1, kdf: TEST_KDF, salt: 's', iv: 'i', rev: 1, updatedAt: 1, writer: 'w' };
    expect(validateMeta(ok)).toBeTruthy();
    expect(() => validateMeta({ ...ok, kdf: { type: 'argon2id', m: 99_999_999, t: 3, p: 1 } })).toThrow();
    expect(() => validateMeta({ ...ok, v: 2 })).toThrow();
    expect(() => validateMeta(null)).toThrow();
    expect(() => validateMeta({ ...ok, n: 'many' })).toThrow();
  });
});
