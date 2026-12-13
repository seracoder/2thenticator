import { describe, expect, it } from 'vitest';
import { createBackupFile, parseBackupFile, verifyBackupFile } from '../src/core/backup';
import { deriveKey, encryptJson, randomBytes, toB64 } from '../src/core/crypto';
import { makeEntry, sanitizeEntry } from '../src/core/entries';
import { backupDue } from '../src/core/backup-reminder';

const entries = [
  makeEntry({ issuer: 'GitHub', label: 'octo', secret: 'JBSWY3DPEHPK3PXP', domain: 'github.com', note: 'codes in safe', group: 'Work' }),
  makeEntry({ issuer: 'Steam', label: 'gabe', secret: 'GEZDGNBVGY3TQOJQ', type: 'steam', digits: 5 }),
];

describe('encrypted backups', () => {
  it('round-trips (Argon2id) including the new fields, and verifies', async () => {
    const file = await createBackupFile('backup-pass-12', entries);
    expect(file.kdf).toMatchObject({ type: 'argon2id' });
    expect(JSON.stringify(file)).not.toContain('JBSWY3DPEHPK3PXP');
    const back = await parseBackupFile(file, 'backup-pass-12');
    expect(back).toHaveLength(2);
    expect(back[0]).toMatchObject({ domain: 'github.com', note: 'codes in safe', group: 'Work' });
    expect(await verifyBackupFile(file, 'backup-pass-12', 2)).toBe(true);
    expect(await verifyBackupFile(file, 'backup-pass-12', 3)).toBe(false);
    expect(await verifyBackupFile(file, 'wrong-password', 2)).toBe(false);
    await expect(parseBackupFile(file, 'wrong-password')).rejects.toThrow();
  });

  it('restores early PBKDF2 backups (iterations field)', async () => {
    const salt = randomBytes(16);
    const key = await deriveKey('old-backup-pass', salt, 600_000);
    const blob = await encryptJson(key, { version: 1, entries });
    const legacy = { app: '2thenticator-backup' as const, version: 1 as const, createdAt: 1, iterations: 600_000, salt: toB64(salt), ...blob };
    expect(await parseBackupFile(legacy, 'old-backup-pass')).toHaveLength(2);
  });

  it('refuses hostile KDF parameters and foreign files', async () => {
    const file = await createBackupFile('backup-pass-12', entries);
    await expect(parseBackupFile({ ...file, kdf: { type: 'pbkdf2', iterations: 2_000_000_000 } }, 'x')).rejects.toThrow(/unsafe|unsupported/i);
    await expect(parseBackupFile({ ...file, kdf: { type: 'argon2id', m: 99_999_999, t: 3, p: 1 } }, 'x')).rejects.toThrow(/unsafe|unsupported/i);
    await expect(parseBackupFile({ ...file, app: 'other' as never }, 'x')).rejects.toThrow(/not a 2thenticator/i);
  });

  it('drops malformed entries from a restored file instead of poisoning the vault', async () => {
    const salt = randomBytes(16);
    const key = await deriveKey('mixed-backup-pass', salt, 1000);
    const blob = await encryptJson(key, { version: 1, entries: [entries[0], { secret: 'not base32 !!!' }, 42, null, { secret: 'GEZDGNBVGY3TQOJQ', type: 'evil', algorithm: 'MD5', digits: 99, period: -5 }] });
    const file = { app: '2thenticator-backup' as const, version: 1 as const, createdAt: 1, iterations: 1000, salt: toB64(salt), ...blob };
    const back = await parseBackupFile(file, 'mixed-backup-pass');
    expect(back).toHaveLength(2);
    expect(back[1]).toMatchObject({ type: 'totp', algorithm: 'SHA1', digits: 6, period: 1 });
  });
});

describe('entry sanitizing', () => {
  it('rejects javascript: icon URLs and caps field sizes', () => {
    const e = sanitizeEntry({ secret: 'JBSWY3DPEHPK3PXP', iconUrl: 'javascript:alert(1)', issuer: 'x'.repeat(1000), note: 'n'.repeat(10_000) })!;
    expect(e.iconUrl).toBeUndefined();
    expect(e.issuer).toHaveLength(200);
    expect(e.note).toHaveLength(4000);
  });
});

describe('backup reminder', () => {
  const day = 86_400_000;
  const now = 100 * day;
  const old = (daysAgo: number) => [{ ...entries[0]!, createdAt: now - daysAgo * day }];
  const s = (over: Partial<{ backupReminderDays: number; lastBackupAt: number; backupSnoozedUntil: number }> = {}) => ({
    backupReminderDays: 30, lastBackupAt: 0, backupSnoozedUntil: 0, ...over,
  });

  it('nudges never-backed-up vaults after a day, not on the first day', () => {
    expect(backupDue(s(), old(0), now)).toBe(false);
    expect(backupDue(s(), old(2), now)).toBe(true);
  });
  it('respects the interval, snooze, off switch and empty vaults', () => {
    expect(backupDue(s({ lastBackupAt: now - 10 * day }), old(90), now)).toBe(false);
    expect(backupDue(s({ lastBackupAt: now - 40 * day }), old(90), now)).toBe(true);
    expect(backupDue(s({ lastBackupAt: now - 40 * day, backupSnoozedUntil: now + day }), old(90), now)).toBe(false);
    expect(backupDue(s({ backupReminderDays: 0 }), old(90), now)).toBe(false);
    expect(backupDue(s(), [], now)).toBe(false);
  });
});
