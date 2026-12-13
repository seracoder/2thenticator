// Portable encrypted backup files (.2thenticator.json): AES-256-GCM with a
// user-chosen password, independent from the master password. Argon2id by default;
// early PBKDF2 backups remain restorable.
import { DEFAULT_KDF, decryptJson, deriveKeyWithKdf, encryptJson, fromB64, randomBytes, toB64, validateKdf, type KdfParams } from './crypto';
import { sanitizeEntry, type Entry } from './entries';

export interface BackupFile {
  app: '2thenticator-backup';
  version: 1;
  createdAt: number;
  kdf?: KdfParams;
  /** Early backups: PBKDF2 iteration count. */
  iterations?: number;
  salt: string;
  iv: string;
  ct: string;
}

export async function createBackupFile(password: string, entries: Entry[]): Promise<BackupFile> {
  const salt = randomBytes(16);
  const key = await deriveKeyWithKdf(password, salt, DEFAULT_KDF);
  const blob = await encryptJson(key, { version: 1, entries });
  return {
    app: '2thenticator-backup',
    version: 1,
    createdAt: Date.now(),
    kdf: DEFAULT_KDF,
    salt: toB64(salt),
    ...blob,
  };
}

export async function parseBackupFile(file: BackupFile, password: string): Promise<Entry[]> {
  if (file?.app !== '2thenticator-backup') throw new Error('Not a 2thenticator backup file');
  const kdf = validateKdf(file.kdf ?? { type: 'pbkdf2', iterations: file.iterations ?? 600_000 });
  const key = await deriveKeyWithKdf(password, fromB64(file.salt), kdf);
  const data = await decryptJson<{ version: 1; entries: unknown[] }>(key, file);
  if (!Array.isArray(data.entries)) throw new Error('Corrupt backup');
  return data.entries.map(sanitizeEntry).filter((e): e is Entry => e !== null);
}

/** Decrypts a freshly written backup and checks it holds the expected number of entries. */
export async function verifyBackupFile(file: BackupFile, password: string, expected: number): Promise<boolean> {
  try {
    return (await parseBackupFile(file, password)).length === expected;
  } catch {
    return false;
  }
}
