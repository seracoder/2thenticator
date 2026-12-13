import { describe, expect, it } from 'vitest';
import { deriveKey, decryptJson, encryptJson, exportKeyB64, importKeyB64, randomBytes } from '../src/core/crypto';

describe('vault crypto', () => {
  it('round-trips JSON through AES-GCM', async () => {
    const key = await deriveKey('correct horse battery staple', randomBytes(16), 1000);
    const secret = { version: 1, entries: [{ id: 'a', secret: 'JBSWY3DPEHPK3PXP' }] };
    const blob = await encryptJson(key, secret);
    expect(blob.iv).not.toBe(blob.ct);
    await expect(decryptJson(key, blob)).resolves.toEqual(secret);
  });

  it('produces a fresh IV per encryption', async () => {
    const key = await deriveKey('x'.repeat(12), randomBytes(16), 1000);
    const a = await encryptJson(key, { hello: 'world' });
    const b = await encryptJson(key, { hello: 'world' });
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
  });

  it('rejects the wrong key (GCM auth)', async () => {
    const k1 = await deriveKey('password-one', randomBytes(16), 1000);
    const k2 = await deriveKey('password-two', randomBytes(16), 1000);
    const blob = await encryptJson(k1, { secret: 'top' });
    await expect(decryptJson(k2, blob)).rejects.toThrow();
  });

  it('survives key export/import', async () => {
    const key = await deriveKey('roundtrip-pass', randomBytes(16), 1000);
    const blob = await encryptJson(key, { v: 42 });
    const restored = await importKeyB64(await exportKeyB64(key));
    await expect(decryptJson(restored, blob)).resolves.toEqual({ v: 42 });
  });

  it('ignores unicode normalization differences', async () => {
    const salt = randomBytes(16);
    const a = await deriveKey('cAFÉ-pass', salt, 1000);
    const b = await deriveKey('cAFE\u0301-pass', salt, 1000); // decomposed É
    const blob = await encryptJson(a, { ok: true });
    await expect(decryptJson(b, blob)).resolves.toEqual({ ok: true });
  });
});

import { DEFAULT_KDF, deriveKeyWithKdf, describeKdf, validateKdf } from '../src/core/crypto';

describe('key derivation', () => {
  it('Argon2id is deterministic per (password, salt, params) and differs across them', async () => {
    const salt = new Uint8Array(16).fill(7);
    const kdf = { type: 'argon2id' as const, m: 8192, t: 1, p: 1 }; // cheap params for the test
    const a = await exportKeyB64(await deriveKeyWithKdf('pw-one', salt, kdf));
    expect(await exportKeyB64(await deriveKeyWithKdf('pw-one', salt, kdf))).toBe(a);
    expect(await exportKeyB64(await deriveKeyWithKdf('pw-two', salt, kdf))).not.toBe(a);
    expect(await exportKeyB64(await deriveKeyWithKdf('pw-one', new Uint8Array(16).fill(8), kdf))).not.toBe(a);
    expect(await exportKeyB64(await deriveKeyWithKdf('pw-one', salt, { ...kdf, t: 2 }))).not.toBe(a);
  });

  it('validates KDF parameters', () => {
    expect(validateKdf(DEFAULT_KDF)).toEqual(DEFAULT_KDF);
    expect(validateKdf({ type: 'pbkdf2', iterations: 600_000 })).toBeTruthy();
    for (const bad of [null, {}, { type: 'md5' }, { type: 'pbkdf2', iterations: 5 }, { type: 'pbkdf2', iterations: 1e12 }, { type: 'argon2id', m: 1, t: 1, p: 1 }, { type: 'argon2id', m: 65536, t: 1000, p: 1 }, { type: 'argon2id', m: 65536, t: 3, p: 99 }]) {
      expect(() => validateKdf(bad)).toThrow();
    }
    expect(describeKdf(DEFAULT_KDF)).toBe('Argon2id (64 MiB, 3 passes)');
  });
});
