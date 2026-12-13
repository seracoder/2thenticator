// Builds password-protected exports exactly the way Aegis / 2FAS / Proton document them, then
// imports them. (The decryptors were also verified against real exports from each app.)
import { describe, expect, it } from 'vitest';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { argon2id } from 'hash-wasm';
import { decryptImport, detectFormat, importEntries } from '../src/core/importers';
import { WrongPasswordError } from '../src/core/encrypted-imports';
import { randomBytes, toB64 } from '../src/core/crypto';

const enc = new TextEncoder();
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

async function gcmEncrypt(keyBytes: Uint8Array, iv: Uint8Array, plain: Uint8Array, aad?: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', keyBytes as BufferSource, 'AES-GCM', false, ['encrypt']);
  const params: AesGcmParams = { name: 'AES-GCM', iv: iv as BufferSource };
  if (aad) params.additionalData = aad as BufferSource;
  return new Uint8Array(await crypto.subtle.encrypt(params, key, plain as BufferSource)); // ciphertext || 16-byte tag
}

const AEGIS_DB = {
  version: 3,
  groups: [{ uuid: 'g-1', name: 'Work' }],
  entries: [
    { type: 'totp', uuid: 'e1', name: 'alice@corp.example', issuer: 'GitHub', note: 'recovery codes in the safe', favorite: true, groups: ['g-1'], info: { secret: 'JBSWY3DPEHPK3PXP', algo: 'SHA1', digits: 6, period: 30 } },
    { type: 'steam', uuid: 'e2', name: 'gabe', issuer: 'Steam', info: { secret: 'GEZDGNBVGY3TQOJQ', algo: 'SHA1', digits: 5, period: 30 } },
  ],
};

async function makeAegisVault(password: string, db: unknown) {
  const master = randomBytes(32);
  const salt = randomBytes(32);
  const slotKey = await scryptAsync(enc.encode(password), salt, { N: 1024, r: 8, p: 1, dkLen: 32 }); // low N: fast test
  const slotNonce = randomBytes(12);
  const wrapped = await gcmEncrypt(slotKey, slotNonce, master);
  const dbNonce = randomBytes(12);
  const sealed = await gcmEncrypt(master, dbNonce, enc.encode(JSON.stringify(db)));
  return JSON.stringify({
    version: 1,
    header: {
      slots: [
        { type: 1, uuid: 's1', key: hex(wrapped.subarray(0, 32)), key_params: { nonce: hex(slotNonce), tag: hex(wrapped.subarray(32)) }, n: 1024, r: 8, p: 1, salt: hex(salt), repaired: true },
      ],
      params: { nonce: hex(dbNonce), tag: hex(sealed.subarray(sealed.length - 16)) },
    },
    db: toB64(sealed.subarray(0, sealed.length - 16)),
  });
}

describe('Aegis encrypted vault', () => {
  it('decrypts and imports groups, notes and favorites', async () => {
    const file = await makeAegisVault('aegis-pass', AEGIS_DB);
    expect(detectFormat(file)).toBe('aegis-encrypted');
    const plain = await decryptImport(file, 'aegis-encrypted', 'aegis-pass');
    expect(plain.format).toBe('aegis');
    const res = importEntries(plain.text, [], plain.format);
    expect(res.entries).toHaveLength(2);
    expect(res.entries[0]).toMatchObject({ issuer: 'GitHub', label: 'alice@corp.example', note: 'recovery codes in the safe', favorite: true, group: 'Work' });
    expect(res.entries[1]).toMatchObject({ type: 'steam', digits: 5 });
  });

  it('rejects a wrong password and bounds scrypt cost from hostile files', async () => {
    const file = await makeAegisVault('right-pass', AEGIS_DB);
    await expect(decryptImport(file, 'aegis-encrypted', 'wrong-pass')).rejects.toBeInstanceOf(WrongPasswordError);
    const hostile = JSON.parse(file);
    hostile.header.slots[0].n = 2 ** 30;
    await expect(decryptImport(JSON.stringify(hostile), 'aegis-encrypted', 'right-pass')).rejects.toBeInstanceOf(WrongPasswordError);
  });
});

describe('2FAS encrypted backup', () => {
  it('decrypts servicesEncrypted (PBKDF2-SHA256 10k + AES-GCM) with groups', async () => {
    const services = [
      { name: 'Cloudflare', secret: 'JBSWY3DPEHPK3PXP', groupId: 'grp', otp: { account: 'me@x.com', issuer: 'Cloudflare', tokenType: 'TOTP', digits: 6, period: 30, algorithm: 'SHA1' } },
    ];
    const salt = randomBytes(256);
    const iv = randomBytes(12);
    const material = await crypto.subtle.importKey('raw', enc.encode('2fas-pass') as BufferSource, 'PBKDF2', false, ['deriveBits']);
    const key = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt as BufferSource, iterations: 10_000, hash: 'SHA-256' }, material, 256));
    const sealed = await gcmEncrypt(key, iv, enc.encode(JSON.stringify(services)));
    const file = JSON.stringify({
      services: [],
      groups: [{ id: 'grp', name: 'Servers' }],
      schemaVersion: 4,
      servicesEncrypted: `${toB64(sealed)}:${toB64(salt)}:${toB64(iv)}`,
    });
    expect(detectFormat(file)).toBe('2fas-encrypted');
    const plain = await decryptImport(file, '2fas-encrypted', '2fas-pass');
    const res = importEntries(plain.text, [], plain.format);
    expect(res.entries[0]).toMatchObject({ issuer: 'Cloudflare', label: 'me@x.com', group: 'Servers' });
    await expect(decryptImport(file, '2fas-encrypted', 'nope')).rejects.toBeInstanceOf(WrongPasswordError);
  });
});

describe('Proton Authenticator encrypted export', () => {
  it('decrypts (Argon2id 19 MiB + AES-GCM with AAD) and handles steam:// entries', async () => {
    const plain = {
      version: 1,
      entries: [
        { id: '1', content: { uri: 'otpauth://totp/Proton:me@proton.me?secret=JBSWY3DPEHPK3PXP&issuer=Proton', entry_type: 'Totp', name: 'me@proton.me' }, note: null },
        { id: '2', content: { uri: 'steam://GEZDGNBVGY3TQOJQ', entry_type: 'Steam', name: 'gaben' }, note: 'main account' },
      ],
    };
    const salt = randomBytes(16);
    const nonce = randomBytes(12);
    const key = await argon2id({ password: 'proton-pass', salt, parallelism: 1, iterations: 2, memorySize: 19 * 1024, hashLength: 32, outputType: 'binary' });
    const sealed = await gcmEncrypt(key, nonce, enc.encode(JSON.stringify(plain)), enc.encode('proton.authenticator.export.v1'));
    const content = new Uint8Array(nonce.length + sealed.length);
    content.set(nonce);
    content.set(sealed, nonce.length);
    const file = JSON.stringify({ version: 1, salt: toB64(salt), content: toB64(content) });

    expect(detectFormat(file)).toBe('proton-encrypted');
    const dec = await decryptImport(file, 'proton-encrypted', 'proton-pass');
    expect(detectFormat(dec.text)).toBe('proton');
    const res = importEntries(dec.text, [], dec.format);
    expect(res.entries).toHaveLength(2);
    expect(res.entries[0]).toMatchObject({ issuer: 'Proton', label: 'me@proton.me' });
    expect(res.entries[1]).toMatchObject({ type: 'steam', issuer: 'Steam', label: 'gaben', note: 'main account' });
    await expect(decryptImport(file, 'proton-encrypted', 'wrong')).rejects.toBeInstanceOf(WrongPasswordError);
  });
});
