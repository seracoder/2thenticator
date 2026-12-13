import { decryptJson, deriveKeyWithKdf, encryptJson, fromB64, randomBytes, toB64, type CipherBlob, type KdfParams } from '../../src/core/crypto';
import { makeEntry, newId, type Entry, type VaultData } from '../../src/core/entries';
import { SyncEngine, type StateStore, type SyncState, type VaultPort } from '../../src/core/sync-engine';
import { pruneTombstones } from '../../src/core/sync-merge';
import { ChromeSyncTransport, type SyncArea } from '../../src/platform/sync-transport';
import { withLock } from '../../src/lib/locks';

export const TEST_KDF: KdfParams = { type: 'pbkdf2', iterations: 1000 };

/** chrome.storage.sync with Chrome's real limits (8 KiB/item, 100 KiB total, 512 items), shared between "devices". */
export class FakeSyncArea implements SyncArea {
  data: Record<string, unknown> = {};
  writes = 0;
  /** Make the next `set` fail with this message (e.g. Chrome's write-rate error). */
  failNextSet?: string;
  private listeners = new Set<(c: Record<string, unknown>) => void>();
  onChanged = {
    addListener: (cb: (c: Record<string, unknown>) => void) => void this.listeners.add(cb),
    removeListener: (cb: (c: Record<string, unknown>) => void) => void this.listeners.delete(cb),
  };

  private clone<T>(v: T): T {
    return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T);
  }
  async get(keys: string | string[] | null) {
    const wanted = keys === null ? Object.keys(this.data) : Array.isArray(keys) ? keys : [keys];
    const out: Record<string, unknown> = {};
    for (const k of wanted) if (k in this.data) out[k] = this.clone(this.data[k]);
    return out;
  }
  async set(items: Record<string, unknown>) {
    if (this.failNextSet) {
      const m = this.failNextSet;
      this.failNextSet = undefined;
      throw new Error(m);
    }
    const next = { ...this.data };
    for (const [k, v] of Object.entries(items)) {
      if (k.length + JSON.stringify(v).length > 8192) throw new Error('QUOTA_BYTES_PER_ITEM quota exceeded');
      next[k] = this.clone(v);
    }
    if (Object.keys(next).length > 512) throw new Error('MAX_ITEMS quota exceeded');
    const total = Object.entries(next).reduce((n, [k, v]) => n + k.length + JSON.stringify(v).length, 0);
    if (total > 102_400) throw new Error('QUOTA_BYTES quota exceeded');
    this.data = next;
    this.writes++;
    this.fire(Object.keys(items));
  }
  async remove(keys: string | string[]) {
    const list = Array.isArray(keys) ? keys : [keys];
    const gone = list.filter((k) => k in this.data);
    for (const k of gone) delete this.data[k];
    if (gone.length) {
      this.writes++;
      this.fire(gone);
    }
  }
  private fire(keys: string[]) {
    const changes = Object.fromEntries(keys.map((k) => [k, {}]));
    for (const cb of this.listeners) cb(changes);
  }
}

interface FakeFile {
  salt: string;
  kdf: KdfParams;
  updatedAt: number;
  iv: string;
  ct: string;
}

let deviceCounter = 0;

/** A simulated browser: its own vault file, key and sync engine, talking to a shared FakeSyncArea. */
export class TestDevice implements VaultPort {
  file?: FakeFile;
  key: CryptoKey | null = null;
  engine: SyncEngine;
  stateSaved?: SyncState;
  private readonly lockName = `test-device-${deviceCounter++}`;
  readonly transport: ChromeSyncTransport;

  constructor(public readonly area: FakeSyncArea, public readonly clock: { t: number }, public readonly name: string) {
    this.transport = new ChromeSyncTransport(area, 1);
    const store: StateStore = {
      load: async () => (this.stateSaved ? { ...this.stateSaved } : undefined),
      save: async (s) => void (this.stateSaved = { ...s }),
    };
    this.engine = new SyncEngine({ port: this, transport: this.transport, store, now: () => this.clock.t, defaultDeviceName: () => name });
  }

  // ---- VaultPort
  async getFile() {
    return this.file ? { salt: this.file.salt, kdf: this.file.kdf, updatedAt: this.file.updatedAt } : undefined;
  }
  async getKey() {
    return this.key;
  }
  async readData(): Promise<VaultData> {
    if (!this.key || !this.file) throw new Error('Vault is locked');
    return decryptJson<VaultData>(this.key, this.file as CipherBlob);
  }
  async writeData(data: VaultData) {
    if (!this.key || !this.file) throw new Error('Vault is locked');
    const blob = await encryptJson(this.key, data);
    this.file = { ...this.file, ...blob, updatedAt: ++this.clock.t };
  }
  async adoptRemote(kdf: KdfParams, salt: string, key: CryptoKey, data: VaultData) {
    const blob = await encryptJson(key, data);
    this.file = { salt, kdf, ...blob, updatedAt: ++this.clock.t };
    this.key = key;
  }
  lock<T>(fn: () => Promise<T>) {
    return withLock(this.lockName, fn);
  }

  // ---- helpers that act like the UI
  async createVault(password: string, entries: Entry[] = []) {
    const salt = randomBytes(16);
    const key = await deriveKeyWithKdf(password, salt, TEST_KDF);
    const blob = await encryptJson(key, { version: 1, entries, tombstones: [] } satisfies VaultData);
    this.file = { salt: toB64(salt), kdf: TEST_KDF, ...blob, updatedAt: ++this.clock.t };
    this.key = key;
    return this;
  }
  async unlock(password: string) {
    this.key = await deriveKeyWithKdf(password, fromB64(this.file!.salt), this.file!.kdf);
    await this.readData(); // throws if wrong
  }
  lockVault() {
    this.key = null;
  }
  /** Read-modify-write like the store does, with automatic tombstones for removed entries. */
  async edit(fn: (entries: Entry[]) => Entry[]) {
    await this.lock(async () => {
      const prev = await this.readData();
      const next = fn(prev.entries);
      const keep = new Set(next.map((e) => e.id));
      this.clock.t += 1;
      const removed = prev.entries.filter((e) => !keep.has(e.id)).map((e) => ({ id: e.id, at: this.clock.t }));
      await this.writeData({ version: 1, entries: next, tombstones: pruneTombstones([...(prev.tombstones ?? []), ...removed], this.clock.t) });
    });
  }
  async changePassword(newPassword: string) {
    const data = await this.readData();
    const salt = randomBytes(16);
    const key = await deriveKeyWithKdf(newPassword, salt, TEST_KDF);
    const blob = await encryptJson(key, data);
    this.file = { salt: toB64(salt), kdf: TEST_KDF, ...blob, updatedAt: ++this.clock.t };
    this.key = key;
  }
  async entries() {
    return (await this.readData()).entries;
  }
  async issuers() {
    return (await this.entries()).filter((e) => !e.deletedAt).map((e) => e.issuer).sort();
  }
  async sync() {
    await this.engine.request();
  }
  async state() {
    return this.engine.state();
  }
}

export function makeTestEntry(issuer: string, t: number, over: Partial<Entry> = {}): Entry {
  return { ...makeEntry({ issuer, label: `${issuer}@x.com`, secret: 'JBSWY3DPEHPK3PXP', ...over }), id: over.id ?? `id-${issuer}`, updatedAt: t, createdAt: t };
}
export { newId };
