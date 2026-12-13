// Vault lifecycle: create / unlock / lock / read / write / change-password.
//
// Storage layout:
//   local  "vault"        : { version, createdAt, updatedAt, kdf | iterations, salt, iv, ct } - AES-256-GCM over JSON
//   local  "persistedKey" : raw key b64, ONLY while "remember on this computer" is enabled (opt-in, weak)
//   session "sessionKey"  : raw key b64 + lockAt - RAM-only in Chrome, cleared on browser exit
//
// Locking rules (important):
//   * The session entry is the single source of truth for "unlocked". getKey() re-checks it on
//     EVERY call, so locking in one extension page (or the background auto-lock) locks all of them.
//   * lockVault() also removes the persisted key: "Lock now" really locks, even with remember-me on.
//   * With remember-me on, auto-lock is disabled (a persisted key would defeat it anyway).
import { storage } from '../platform/storage';
import type { Entry, VaultData } from './entries';
import { pruneTombstones } from './sync-merge';
import { withLock } from '../lib/locks';
import {
  DEFAULT_KDF,
  decryptJson,
  deriveKeyWithKdf,
  describeKdf,
  encryptJson,
  exportKeyB64,
  fromB64,
  importKeyB64,
  randomBytes,
  toB64,
  validateKdf,
  type KdfParams,
} from './crypto';

const VAULT_KEY = 'vault';
const SESSION_KEY = 'sessionKey';
const PERSISTED_KEY = 'persistedKey';
const LEGACY_ITERATIONS = 600_000;

export interface VaultFile {
  version: 1;
  createdAt: number;
  updatedAt: number;
  /** Key-derivation parameters (current format). */
  kdf?: KdfParams;
  /** Early development vaults: PBKDF2 iteration count (no `kdf` field). */
  iterations?: number;
  salt: string;
  iv: string;
  ct: string;
}

export interface SessionState {
  key: string;
  lockAt: number; // epoch ms; 0 = never
}

let cachedKey: CryptoKey | null = null;
let cachedKeyB64: string | null = null;

export function vaultKdf(file: VaultFile): KdfParams {
  return validateKdf(file.kdf ?? { type: 'pbkdf2', iterations: file.iterations ?? LEGACY_ITERATIONS });
}

export async function getVaultFile(): Promise<VaultFile | undefined> {
  return storage.get<VaultFile>('local', VAULT_KEY);
}

export async function vaultExists(): Promise<boolean> {
  return (await getVaultFile()) !== undefined;
}

/** Human-readable KDF of the stored vault (for the Security page). */
export async function describeVaultKdf(): Promise<string | null> {
  const file = await getVaultFile();
  if (!file) return null;
  try {
    return describeKdf(vaultKdf(file));
  } catch {
    return null;
  }
}

export async function createVault(password: string): Promise<void> {
  const salt = randomBytes(16);
  const key = await deriveKeyWithKdf(password, salt, DEFAULT_KDF);
  const blob = await encryptJson(key, { version: 1, entries: [] } satisfies VaultData);
  const file: VaultFile = {
    version: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    kdf: DEFAULT_KDF,
    salt: toB64(salt),
    ...blob,
  };
  await storage.set('local', VAULT_KEY, file);
  await adoptKey(key);
}

/** Re-encrypts `data` under a fresh salt + the current default KDF. Returns the new key. */
async function rewrap(password: string, data: VaultData, file: VaultFile): Promise<CryptoKey> {
  const salt = randomBytes(16);
  const key = await deriveKeyWithKdf(password, salt, DEFAULT_KDF);
  const blob = await encryptJson(key, data);
  const { iterations: _legacy, ...rest } = file;
  void _legacy;
  await storage.set<VaultFile>('local', VAULT_KEY, {
    ...rest,
    kdf: DEFAULT_KDF,
    salt: toB64(salt),
    ...blob,
    updatedAt: Date.now(),
  });
  return key;
}

export async function unlockVault(password: string): Promise<void> {
  const file = await getVaultFile();
  if (!file) throw new Error('No vault found');
  const kdf = vaultKdf(file);
  let key = await deriveKeyWithKdf(password, fromB64(file.salt), kdf);
  const data = await decryptJson<VaultData>(key, file); // throws on wrong password (GCM auth)

  // Silently move early (PBKDF2) vaults to Argon2id now that we have the password.
  if (kdf.type === 'pbkdf2') {
    try {
      key = await rewrap(password, data, file);
    } catch {
      /* keep the working legacy vault if the upgrade fails */
    }
  }
  await adoptKey(key);
}

async function adoptKey(key: CryptoKey): Promise<void> {
  const b64 = await exportKeyB64(key);
  cachedKey = key;
  cachedKeyB64 = b64;
  const autoLockMs = await getAutoLockMs();
  await storage.set<SessionState>('session', SESSION_KEY, {
    key: b64,
    lockAt: autoLockMs === 0 ? 0 : Date.now() + autoLockMs,
  });
  if (await isKeepUnlockedSetting()) await storage.set('local', PERSISTED_KEY, b64);
}

async function isKeepUnlockedSetting(): Promise<boolean> {
  return !!(await storage.get<{ keepUnlocked?: boolean }>('local', 'settings'))?.keepUnlocked;
}

export async function getAutoLockMs(): Promise<number> {
  const settings = await storage.get<{ autoLockMinutes?: number; keepUnlocked?: boolean }>('local', 'settings');
  if (settings?.keepUnlocked) return 0; // remember-me disables auto-lock
  return (settings?.autoLockMinutes ?? 5) * 60_000;
}

/** Slides the auto-lock window forward (called on user activity). */
export async function touchActivity(): Promise<void> {
  const session = await storage.get<SessionState>('session', SESSION_KEY);
  if (!session) return;
  const autoLockMs = await getAutoLockMs();
  if (autoLockMs === 0) return;
  session.lockAt = Date.now() + autoLockMs;
  await storage.set('session', SESSION_KEY, session);
}

export async function isUnlocked(): Promise<boolean> {
  return (await getKey()) !== null;
}

/**
 * Returns the vault key if unlocked, else null. The session entry is re-validated on every
 * call; the in-memory key is only a cache of what the session holds.
 */
export async function getKey(): Promise<CryptoKey | null> {
  const session = await storage.get<SessionState>('session', SESSION_KEY);
  if (session) {
    if (session.lockAt !== 0 && Date.now() > session.lockAt) {
      await lockVault();
      return null;
    }
    if (!cachedKey || cachedKeyB64 !== session.key) {
      cachedKey = await importKeyB64(session.key);
      cachedKeyB64 = session.key;
    }
    return cachedKey;
  }

  // Browser-restart path: only reachable while remember-me is enabled.
  const persisted = await storage.get<string>('local', PERSISTED_KEY);
  if (persisted) {
    cachedKey = await importKeyB64(persisted);
    cachedKeyB64 = persisted;
    await storage.set<SessionState>('session', SESSION_KEY, { key: persisted, lockAt: 0 });
    return cachedKey;
  }

  cachedKey = null;
  cachedKeyB64 = null;
  return null;
}

export async function lockVault(): Promise<void> {
  cachedKey = null;
  cachedKeyB64 = null;
  await storage.remove('session', SESSION_KEY);
  // A persisted key would silently re-open the vault, so a lock removes it too.
  // It is re-saved the next time the vault is unlocked with the password (if remember-me is on).
  await storage.remove('local', PERSISTED_KEY);
}

/** Deletes the vault and every key derived from it (the "forgot password" path). */
export async function resetVault(): Promise<void> {
  await lockVault();
  await storage.remove('local', VAULT_KEY);
}

export async function isPersistedUnlockEnabled(): Promise<boolean> {
  return (await storage.get<string>('local', PERSISTED_KEY)) !== undefined;
}

/**
 * Enables/disables "remember on this computer". Call AFTER saving the matching
 * `keepUnlocked` setting so auto-lock is computed with the new value.
 */
export async function setPersistedUnlock(enabled: boolean): Promise<void> {
  if (enabled) {
    const key = await getKey();
    if (!key) throw new Error('Vault is locked');
    await storage.set('local', PERSISTED_KEY, await exportKeyB64(key));
    const session = await storage.get<SessionState>('session', SESSION_KEY);
    if (session) await storage.set('session', SESSION_KEY, { ...session, lockAt: 0 });
    return;
  }
  await storage.remove('local', PERSISTED_KEY);
  const session = await storage.get<SessionState>('session', SESSION_KEY);
  if (session) {
    const ms = await getAutoLockMs();
    await storage.set('session', SESSION_KEY, { ...session, lockAt: ms === 0 ? 0 : Date.now() + ms });
  }
}

export async function readVault(): Promise<VaultData> {
  const key = await getKey();
  if (!key) throw new Error('Vault is locked');
  const file = await getVaultFile();
  if (!file) throw new Error('No vault found');
  return decryptJson<VaultData>(key, file);
}

/** Serialises every vault read-modify-write across popup, manager tab and background worker. */
export function withVaultLock<T>(fn: () => Promise<T>): Promise<T> {
  return withLock('vault-write', fn);
}

/** Encrypts and stores complete vault data as-is. Returns the `updatedAt` stamp of the written file. */
export async function writeVaultData(data: VaultData): Promise<number> {
  const key = await getKey();
  if (!key) throw new Error('Vault is locked');
  const file = await getVaultFile();
  if (!file) throw new Error('No vault found');
  const blob = await encryptJson(key, data);
  const updatedAt = Date.now();
  await storage.set<VaultFile>('local', VAULT_KEY, { ...file, ...blob, updatedAt });
  return updatedAt;
}

/**
 * Stores the entry list. Entries that disappeared since the last write were permanently deleted:
 * remember them as tombstones so the deletion can propagate through sync.
 */
export async function writeEntries(entries: Entry[]): Promise<number> {
  const prev = await readVault();
  const keep = new Set(entries.map((e) => e.id));
  const now = Date.now();
  const removed = prev.entries.filter((e) => !keep.has(e.id)).map((e) => ({ id: e.id, at: now }));
  const tombstones = pruneTombstones([...(prev.tombstones ?? []), ...removed], now);
  return writeVaultData({ version: 1, entries, tombstones });
}

/**
 * Sync "join" / "re-key": replaces the local vault with `data`, encrypted under a key that was
 * derived from another device's salt + KDF, and unlocks with it.
 */
export async function adoptRemoteVault(kdf: KdfParams, salt: string, key: CryptoKey, data: VaultData): Promise<void> {
  const existing = await getVaultFile();
  const blob = await encryptJson(key, data);
  const now = Date.now();
  await storage.set<VaultFile>('local', VAULT_KEY, {
    version: 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    kdf: validateKdf(kdf),
    salt,
    ...blob,
  });
  await adoptKey(key);
}

/** Checks the master password against the stored vault without unlocking anything. */
export async function verifyMasterPassword(password: string): Promise<boolean> {
  const file = await getVaultFile();
  if (!file) return false;
  try {
    const key = await deriveKeyWithKdf(password, fromB64(file.salt), vaultKdf(file));
    await decryptJson<VaultData>(key, file);
    return true;
  } catch {
    return false;
  }
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const file = await getVaultFile();
  if (!file) throw new Error('No vault found');
  const oldKey = await deriveKeyWithKdf(currentPassword, fromB64(file.salt), vaultKdf(file));
  const data = await decryptJson<VaultData>(oldKey, file); // verifies the current password
  const newKey = await rewrap(newPassword, data, file);
  await adoptKey(newKey); // also refreshes the persisted key when remember-me is on
}
