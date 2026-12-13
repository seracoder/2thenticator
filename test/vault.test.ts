import { describe, expect, it } from 'vitest';
import {
  changePassword,
  createVault,
  describeVaultKdf,
  getKey,
  getVaultFile,
  isPersistedUnlockEnabled,
  isUnlocked,
  lockVault,
  readVault,
  resetVault,
  setPersistedUnlock,
  unlockVault,
  vaultExists,
  writeEntries,
} from '../src/core/vault';
import { deriveKey, encryptJson, randomBytes, toB64 } from '../src/core/crypto';
import { storage } from '../src/platform/storage';
import { makeEntry } from '../src/core/entries';

describe('vault lifecycle', () => {
  it('creates (Argon2id), reads, writes, locks and unlocks', async () => {
    await createVault('master-password-1');
    expect(await readVault()).toMatchObject({ version: 1, entries: [] });
    expect((await getVaultFile())?.kdf).toMatchObject({ type: 'argon2id' });
    expect(await describeVaultKdf()).toMatch(/Argon2id/);

    await writeEntries([makeEntry({ issuer: 'GitHub', label: 'octo', secret: 'JBSWY3DPEHPK3PXP' })]);
    expect((await readVault()).entries).toHaveLength(1);

    await lockVault();
    expect(await getKey()).toBeNull();
    await expect(readVault()).rejects.toThrow(/locked/i);

    await expect(unlockVault('nope')).rejects.toThrow();
    await lockVault();
    await unlockVault('master-password-1');
    expect((await readVault()).entries).toHaveLength(1);
  });

  it('persists the vault encrypted: raw ciphertext is unreadable', async () => {
    await createVault('another-pass-123');
    await writeEntries([makeEntry({ issuer: 'SecretService', secret: 'GEZDGNBVGY3TQOJQ' })]);
    const file = await storage.get<{ ct: string }>('local', 'vault');
    const decoded = atob(file!.ct);
    expect(decoded).not.toContain('SecretService');
    expect(decoded).not.toContain('GEZDGNBVGY3TQOJQ');
  });

  it('changes the master password (old fails, new works)', async () => {
    await createVault('old-password-11');
    await writeEntries([makeEntry({ issuer: 'X', secret: 'JBSWY3DPEHPK3PXP' })]);
    await changePassword('old-password-11', 'new-password-22');

    await lockVault();
    await expect(unlockVault('old-password-11')).rejects.toThrow();
    await unlockVault('new-password-22');
    expect((await readVault()).entries).toHaveLength(1);
    await expect(changePassword('wrong', 'whatever-12345')).rejects.toThrow();
  });

  it('refuses unsafe KDF parameters from a tampered vault file', async () => {
    await createVault('tamper-pass-123');
    const file = (await getVaultFile())!;
    await storage.set('local', 'vault', { ...file, kdf: { type: 'argon2id', m: 4_000_000, t: 3, p: 1 } });
    await lockVault();
    await expect(unlockVault('tamper-pass-123')).rejects.toThrow(/unsafe|unsupported/i);
  });
});

describe('locking is real (regression: auto-lock/lock in another page must lock this one)', () => {
  it('stops reporting unlocked once the session entry is gone, even with a key cached in memory', async () => {
    await createVault('lock-pass-12345');
    expect(await isUnlocked()).toBe(true); // key is now cached in this context
    await storage.remove('session', 'sessionKey'); // what the background auto-lock / another page does
    expect(await isUnlocked()).toBe(false);
    await expect(writeEntries([])).rejects.toThrow(/locked/i);
    await expect(readVault()).rejects.toThrow(/locked/i);
  });

  it('locks when the session lockAt has passed', async () => {
    await createVault('expiry-pass-123');
    const session = await storage.get<{ key: string; lockAt: number }>('session', 'sessionKey');
    await storage.set('session', 'sessionKey', { ...session!, lockAt: Date.now() - 1000 });
    expect(await isUnlocked()).toBe(false);
    expect(await storage.get('session', 'sessionKey')).toBeUndefined();
  });

  it('picks up an unlock performed in another page', async () => {
    await createVault('shared-pass-123');
    const session = await storage.get<{ key: string; lockAt: number }>('session', 'sessionKey');
    await lockVault();
    await storage.set('session', 'sessionKey', session); // another page unlocked
    expect(await isUnlocked()).toBe(true);
  });
});

describe('"remember on this computer" (opt-in)', () => {
  it('survives a restart, but Lock now still locks and disables the shortcut until the next password unlock', async () => {
    await createVault('reboot-pass-1234');
    await expect(isPersistedUnlockEnabled()).resolves.toBe(false);

    await storage.set('local', 'settings', { keepUnlocked: true, autoLockMinutes: 5 });
    await setPersistedUnlock(true);
    expect(await isPersistedUnlockEnabled()).toBe(true);
    expect((await storage.get<{ lockAt: number }>('session', 'sessionKey'))?.lockAt).toBe(0); // auto-lock off

    // browser restart: session storage is wiped, the local key remains
    await storage.remove('session', 'sessionKey');
    expect(await isUnlocked()).toBe(true);
    expect((await readVault()).entries).toHaveLength(0);

    // Lock now: really locked, even after another "restart"
    await lockVault();
    expect(await isUnlocked()).toBe(false);
    expect(await isPersistedUnlockEnabled()).toBe(false);

    // typing the password re-arms remember-me (the setting is still on)
    await unlockVault('reboot-pass-1234');
    expect(await isPersistedUnlockEnabled()).toBe(true);

    // turning it off removes the key and restores auto-lock
    await storage.set('local', 'settings', { keepUnlocked: false, autoLockMinutes: 5 });
    await setPersistedUnlock(false);
    expect(await isPersistedUnlockEnabled()).toBe(false);
    expect((await storage.get<{ lockAt: number }>('session', 'sessionKey'))?.lockAt).toBeGreaterThan(Date.now());
    await storage.remove('session', 'sessionKey');
    expect(await isUnlocked()).toBe(false);
  });

  it('keeps the persisted key in step when the password changes', async () => {
    await createVault('first-password-12');
    await storage.set('local', 'settings', { keepUnlocked: true });
    await setPersistedUnlock(true);
    await writeEntries([makeEntry({ issuer: 'Y', secret: 'JBSWY3DPEHPK3PXP' })]);
    await changePassword('first-password-12', 'second-password-34');
    await storage.remove('session', 'sessionKey'); // restart
    expect((await readVault()).entries).toHaveLength(1); // persisted key matches the re-encrypted vault
    await storage.set('local', 'settings', {});
  });

  it('resetVault deletes the vault and every key', async () => {
    await createVault('reset-pass-12345');
    await resetVault();
    expect(await vaultExists()).toBe(false);
    expect(await isUnlocked()).toBe(false);
  });
});

describe('legacy PBKDF2 vaults', () => {
  it('still unlock and are silently upgraded to Argon2id', async () => {
    await resetVault();
    const password = 'legacy-password-1';
    const salt = randomBytes(16);
    const key = await deriveKey(password, salt, 600_000);
    const blob = await encryptJson(key, { version: 1, entries: [makeEntry({ issuer: 'Old', secret: 'JBSWY3DPEHPK3PXP' })] });
    await storage.set('local', 'vault', {
      version: 1,
      createdAt: 1,
      updatedAt: 1,
      iterations: 600_000, // legacy layout: no `kdf` field
      salt: toB64(salt),
      ...blob,
    });
    expect(await describeVaultKdf()).toMatch(/PBKDF2/);

    await unlockVault(password);
    expect((await readVault()).entries[0]).toMatchObject({ issuer: 'Old' });
    const upgraded = (await getVaultFile())!;
    expect(upgraded.kdf).toMatchObject({ type: 'argon2id' });
    expect(upgraded.iterations).toBeUndefined();

    await lockVault();
    await unlockVault(password); // works under the new KDF
    expect((await readVault()).entries).toHaveLength(1);
    await expect(unlockVault('wrong-password-1')).rejects.toThrow();
  });
});

import { adoptRemoteVault, verifyMasterPassword, writeVaultData } from '../src/core/vault';
import { deriveKeyWithKdf, randomBytes as rb, toB64 as b64 } from '../src/core/crypto';

describe('vault pieces used by sync', () => {
  it('records tombstones for permanently removed entries and keeps them across writes', async () => {
    await resetVault();
    await createVault('tomb-pass-12345');
    const a = makeEntry({ issuer: 'A', secret: 'JBSWY3DPEHPK3PXP' });
    const b = makeEntry({ issuer: 'B', secret: 'GEZDGNBVGY3TQOJQ' });
    await writeEntries([a, b]);
    expect((await readVault()).tombstones ?? []).toHaveLength(0);
    await writeEntries([a]); // b removed for good
    let ts = (await readVault()).tombstones!;
    expect(ts.map((t) => t.id)).toEqual([b.id]);
    await writeEntries([a, makeEntry({ issuer: 'C', secret: 'JBSWY3DPEHPK3PXQ' })]); // unrelated write keeps it
    ts = (await readVault()).tombstones!;
    expect(ts.map((t) => t.id)).toEqual([b.id]);
  });

  it('writeVaultData stores data exactly as given', async () => {
    await writeVaultData({ version: 1, entries: [], tombstones: [{ id: 'x', at: 5 }] });
    expect((await readVault()).tombstones).toEqual([{ id: 'x', at: 5 }]);
  });

  it('verifyMasterPassword checks without unlocking or changing anything', async () => {
    await resetVault();
    await createVault('verify-pass-1234');
    await lockVault();
    expect(await verifyMasterPassword('verify-pass-1234')).toBe(true);
    expect(await verifyMasterPassword('wrong')).toBe(false);
    expect(await isUnlocked()).toBe(false);
  });

  it('adoptRemoteVault re-keys the vault to another device’s salt/KDF and unlocks with it', async () => {
    await resetVault();
    await createVault('local-pass-12345');
    const salt = rb(16);
    const kdf = { type: 'pbkdf2' as const, iterations: 1000 };
    const key = await deriveKeyWithKdf('shared-pass-12345', salt, kdf);
    await adoptRemoteVault(kdf, b64(salt), key, { version: 1, entries: [makeEntry({ issuer: 'Remote', secret: 'JBSWY3DPEHPK3PXP' })] });
    expect((await readVault()).entries[0]).toMatchObject({ issuer: 'Remote' });
    await lockVault();
    await expect(unlockVault('local-pass-12345')).rejects.toThrow(); // old password no longer opens it
    await unlockVault('shared-pass-12345');
    expect((await readVault()).entries).toHaveLength(1);
  });
});
