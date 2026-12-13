// Sync engine: keeps the local vault and the encrypted snapshot in the browser's sync storage
// converged. All side effects go through three small interfaces (VaultPort, SyncTransport,
// StateStore) so the same code runs in the extension and in multi-device unit tests.
//
// Model: every device that syncs shares ONE key - the one derived from the master password and
// the salt stored in the snapshot meta. A new device "joins" by typing the master password. If the
// password is changed on one device the salt changes, and the others are asked for the new one.
import {
  SyncDecryptError,
  decodeSnapshot,
  encodeSnapshot,
  type SyncMeta,
} from './sync-codec';
import { decryptJson, deriveKeyWithKdf, encryptJson, fromB64, type KdfParams } from './crypto';
import { newId, type VaultData } from './entries';
import { canonical, mergeData, mergeForJoin, toSyncData, type SyncData } from './sync-merge';
import { SyncQuotaError, SyncRateLimitError, type SyncTransport, type SyncUsage } from '../platform/sync-transport';
import { withLock } from '../lib/locks';

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'locked' | 'needs-password' | 'error';
export type SyncErrorCode = 'quota' | 'ratelimit' | 'remote-missing' | 'replaced' | 'rekeyed' | 'decrypt' | 'other';

export interface SyncState {
  enabled: boolean;
  deviceId: string;
  deviceName: string;
  vaultId?: string;
  /** Vault salt as of the last successful sync - tells "I changed the password" from "someone else did". */
  syncedSalt?: string;
  lastRemoteGen?: string;
  lastLocalStamp?: number;
  lastSyncAt?: number;
  lastHeartbeatAt?: number;
  enabledAt?: number;
  rev: number;
  status: SyncStatus;
  error?: string;
  errorCode?: SyncErrorCode;
  /** A sync was requested while the vault was locked. */
  pending?: boolean;
}

export interface StateStore {
  load(): Promise<SyncState | undefined>;
  save(state: SyncState): Promise<void>;
}

export interface LocalVaultInfo {
  salt: string;
  kdf: KdfParams;
  updatedAt: number;
}

export interface VaultPort {
  getFile(): Promise<LocalVaultInfo | undefined>;
  getKey(): Promise<CryptoKey | null>;
  readData(): Promise<VaultData>;
  writeData(data: VaultData): Promise<void>;
  adoptRemote(kdf: KdfParams, salt: string, key: CryptoKey, data: VaultData): Promise<void>;
  /** Mutual exclusion with every other local writer of the vault. */
  lock<T>(fn: () => Promise<T>): Promise<T>;
}

export interface EngineDeps {
  port: VaultPort;
  transport: SyncTransport;
  store: StateStore;
  now?: () => number;
  defaultDeviceName?: () => string;
}

export interface DeviceInfo {
  id: string;
  name: string;
  lastSeen: number;
  self: boolean;
}

export class RemoteExistsError extends Error {
  constructor(public readonly meta: SyncMeta) {
    super('Synced data from another vault already exists');
    this.name = 'RemoteExistsError';
  }
}
export class NoRemoteError extends Error {
  constructor() {
    super('No synced vault was found in this browser’s sync storage');
    this.name = 'NoRemoteError';
  }
}
export class VaultLockedError extends Error {
  constructor() {
    super('Vault is locked');
    this.name = 'VaultLockedError';
  }
}

const HEARTBEAT_EVERY_MS = 30 * 60_000;
const DEVICE_STALE_MS = 90 * 86_400_000;

export class SyncEngine {
  private readonly port: VaultPort;
  private readonly transport: SyncTransport;
  private readonly store: StateStore;
  private readonly now: () => number;
  private readonly defaultName: () => string;
  private queued: Promise<void> | null = null;

  constructor(deps: EngineDeps) {
    this.port = deps.port;
    this.transport = deps.transport;
    this.store = deps.store;
    this.now = deps.now ?? Date.now;
    this.defaultName = deps.defaultDeviceName ?? (() => 'This device');
  }

  // ------------------------------------------------------------------ state

  async state(): Promise<SyncState> {
    const saved = await this.store.load();
    if (saved) return saved;
    return { enabled: false, deviceId: newId(), deviceName: this.defaultName(), rev: 0, status: 'off' };
  }

  private async patch(p: Partial<SyncState>): Promise<SyncState> {
    const next = { ...(await this.state()), ...p };
    await this.store.save(next);
    return next;
  }

  async setDeviceName(name: string): Promise<void> {
    await this.patch({ deviceName: name.trim().slice(0, 40) || this.defaultName() });
  }

  // ------------------------------------------------------------------ inspection

  async inspectRemote(): Promise<{ exists: boolean; meta?: SyncMeta; usage: SyncUsage }> {
    const [meta, usage] = await Promise.all([this.transport.readMeta(), this.transport.usage()]);
    return { exists: meta !== null, meta: meta ?? undefined, usage };
  }

  async usage(): Promise<SyncUsage> {
    return this.transport.usage();
  }

  /** Other devices that have checked in (names are encrypted with the vault key). */
  async listDevices(): Promise<DeviceInfo[]> {
    const st = await this.state();
    const key = await this.port.getKey();
    if (!key) return [];
    const records = await this.transport.readDevices();
    const out: DeviceInfo[] = [];
    for (const [id, rec] of Object.entries(records)) {
      try {
        const info = await decryptJson<{ name: string }>(key, rec);
        out.push({ id, name: info.name, lastSeen: rec.t, self: id === st.deviceId });
      } catch {
        /* encrypted under an older key: ignore */
      }
    }
    return out.sort((a, b) => b.lastSeen - a.lastSeen);
  }

  // ------------------------------------------------------------------ triggers

  /** Requests a sync pass. Requests that arrive while one is already waiting share it. */
  request(): Promise<void> {
    if (this.queued) return this.queued;
    const run = withLock('sync', async () => {
      this.queued = null;
      await this.runCycle();
    });
    this.queued = run;
    return run;
  }

  // ------------------------------------------------------------------ user actions

  /** First device: upload this vault. Throws RemoteExistsError if sync data already exists. */
  enable(): Promise<void> {
    return withLock('sync', async () => {
      const key = await this.port.getKey();
      const file = await this.port.getFile();
      if (!key || !file) throw new VaultLockedError();
      const existing = await this.transport.readMeta();
      if (existing) throw new RemoteExistsError(existing);
      await this.startFresh(key, file);
    });
  }

  /** Replace whatever is in sync storage with this device's vault (new sync identity). */
  replaceRemoteWithLocal(): Promise<void> {
    return withLock('sync', async () => {
      const key = await this.port.getKey();
      const file = await this.port.getFile();
      if (!key || !file) throw new VaultLockedError();
      await this.startFresh(key, file);
    });
  }

  private async startFresh(key: CryptoKey, file: LocalVaultInfo): Promise<void> {
    const st = await this.state();
    const vaultId = newId();
    let data!: SyncData;
    let stamp = file.updatedAt;
    await this.port.lock(async () => {
      data = toSyncData(await this.port.readData());
      stamp = (await this.port.getFile())?.updatedAt ?? stamp;
    });
    const rev = st.rev + 1;
    const snap = await encodeSnapshot(key, { vaultId, kdf: file.kdf, salt: file.salt, writer: st.deviceId, rev }, data);
    await this.transport.writeSnapshot(snap);
    await this.patch({
      enabled: true, vaultId, syncedSalt: file.salt, lastRemoteGen: snap.meta.gen, lastLocalStamp: stamp,
      lastSyncAt: this.now(), enabledAt: this.now(), rev, status: 'idle', error: undefined, errorCode: undefined, pending: false,
    });
    await this.heartbeat(key, true);
  }

  /**
   * Join the synced vault with its master password: decrypts the snapshot, merges this device's
   * entries in (skipping duplicates), and re-keys the local vault to the shared key. Also the way
   * out of "needs password" after the password was changed elsewhere. Works without a local vault.
   */
  joinRemote(password: string): Promise<void> {
    return withLock('sync', async () => {
      const remote = await this.transport.readSnapshot();
      if (!remote) throw new NoRemoteError();
      const meta = remote.meta;
      const key = await deriveKeyWithKdf(password, fromB64(meta.salt), meta.kdf);
      const remoteData = await decodeSnapshot(key, remote); // SyncDecryptError on a wrong password

      const existing = await this.port.getFile();
      if (existing && !(await this.port.getKey())) throw new VaultLockedError(); // never overwrite what we can't read
      let merged!: SyncData;
      let stamp = 0;
      await this.port.lock(async () => {
        const local: SyncData = existing ? toSyncData(await this.port.readData()) : { entries: [], tombstones: [] };
        merged = mergeForJoin(toSyncData(remoteData), local, this.now());
        await this.port.adoptRemote(meta.kdf, meta.salt, key, { version: 1, ...merged });
        stamp = (await this.port.getFile())?.updatedAt ?? 0;
      });

      const st = await this.state();
      let gen = meta.gen;
      let rev = Math.max(st.rev, meta.rev);
      if (canonical(merged) !== canonical(remoteData)) {
        rev += 1;
        const snap = await encodeSnapshot(key, { vaultId: meta.vaultId, kdf: meta.kdf, salt: meta.salt, writer: st.deviceId, rev }, merged);
        await this.transport.writeSnapshot(snap);
        gen = snap.meta.gen;
      }
      await this.patch({
        enabled: true, vaultId: meta.vaultId, syncedSalt: meta.salt, lastRemoteGen: gen, lastLocalStamp: stamp,
        lastSyncAt: this.now(), enabledAt: st.enabledAt ?? this.now(), rev, status: 'idle', error: undefined, errorCode: undefined, pending: false,
      });
      await this.heartbeat(key, true);
    });
  }

  disable(deleteRemote: boolean): Promise<void> {
    return withLock('sync', async () => {
      const st = await this.state();
      if (deleteRemote) await this.transport.clearAll();
      else await this.transport.removeDevice(st.deviceId).catch(() => undefined);
      await this.patch({
        enabled: false, status: 'off', error: undefined, errorCode: undefined, pending: false,
        vaultId: undefined, syncedSalt: undefined, lastRemoteGen: undefined, lastLocalStamp: undefined,
      });
    });
  }

  // ------------------------------------------------------------------ the sync pass

  private async runCycle(): Promise<void> {
    const st = await this.state();
    if (!st.enabled) return;
    const key = await this.port.getKey();
    if (!key) {
      await this.patch({ status: 'locked', pending: true });
      return;
    }
    try {
      await this.cycleWithKey(st, key);
    } catch (err) {
      await this.patch(this.describeError(err));
    }
  }

  private describeError(err: unknown): Partial<SyncState> {
    if (err instanceof SyncQuotaError) return { status: 'error', errorCode: 'quota', error: err.message };
    if (err instanceof SyncRateLimitError) return { status: 'error', errorCode: 'ratelimit', error: err.message };
    if (err instanceof SyncDecryptError) return { status: 'error', errorCode: 'decrypt', error: err.message };
    return { status: 'error', errorCode: 'other', error: `Sync failed: ${err instanceof Error ? err.message : String(err)}` };
  }

  private async cycleWithKey(st: SyncState, key: CryptoKey): Promise<void> {
    const file = await this.port.getFile();
    if (!file || !st.vaultId) return;
    const remote = await this.transport.readSnapshot();
    if (!remote) {
      await this.patch({
        status: 'error', errorCode: 'remote-missing',
        error: 'The synced copy is gone from browser sync (it may have been deleted on another device).',
      });
      return;
    }
    const meta = remote.meta;
    if (meta.vaultId !== st.vaultId) {
      await this.patch({ status: 'needs-password', errorCode: 'replaced', error: 'The synced vault was replaced from another device. Enter its master password to rejoin.' });
      return;
    }

    if (meta.salt !== file.salt) {
      const weRekeyed = file.salt !== st.syncedSalt;
      if (weRekeyed && meta.salt === st.syncedSalt) {
        await this.pushLocalRekeyed(st, key, file); // we changed the master password: publish it
        return;
      }
      await this.patch({
        status: 'needs-password', errorCode: 'rekeyed',
        error: 'The master password was changed on another device. Enter the new password to keep syncing.',
      });
      return;
    }

    if (st.lastRemoteGen === meta.gen && st.lastLocalStamp === file.updatedAt) {
      await this.patch({ status: 'idle', error: undefined, errorCode: undefined, pending: false });
      await this.heartbeat(key, false);
      return;
    }

    const remoteData = await decodeSnapshot(key, remote);
    let merged!: SyncData;
    let stamp = file.updatedAt;
    await this.port.lock(async () => {
      const local = toSyncData(await this.port.readData());
      merged = mergeData(local, remoteData, this.now());
      if (canonical(merged) !== canonical(local)) await this.port.writeData({ version: 1, ...merged });
      // Record the stamp of what we just reconciled; a later local edit will differ and sync next time.
      stamp = (await this.port.getFile())?.updatedAt ?? stamp;
    });

    let gen = meta.gen;
    let rev = Math.max(st.rev, meta.rev);
    if (canonical(merged) !== canonical(remoteData)) {
      rev += 1;
      const snap = await encodeSnapshot(key, { vaultId: st.vaultId, kdf: file.kdf, salt: file.salt, writer: st.deviceId, rev }, merged);
      await this.transport.writeSnapshot(snap);
      gen = snap.meta.gen;
    }
    await this.patch({
      lastRemoteGen: gen, lastLocalStamp: stamp, lastSyncAt: this.now(), syncedSalt: file.salt, rev,
      status: 'idle', error: undefined, errorCode: undefined, pending: false,
    });
    await this.heartbeat(key, false);
  }

  private async pushLocalRekeyed(st: SyncState, key: CryptoKey, file: LocalVaultInfo): Promise<void> {
    let data!: SyncData;
    let stamp = file.updatedAt;
    await this.port.lock(async () => {
      data = toSyncData(await this.port.readData());
      stamp = (await this.port.getFile())?.updatedAt ?? stamp;
    });
    const rev = st.rev + 1;
    const snap = await encodeSnapshot(key, { vaultId: st.vaultId!, kdf: file.kdf, salt: file.salt, writer: st.deviceId, rev }, data);
    await this.transport.writeSnapshot(snap);
    await this.patch({
      lastRemoteGen: snap.meta.gen, lastLocalStamp: stamp, lastSyncAt: this.now(), syncedSalt: file.salt, rev,
      status: 'idle', error: undefined, errorCode: undefined, pending: false,
    });
    await this.heartbeat(key, true);
  }

  /** Lets other devices (and the UI) see that this device is syncing. Encrypted; rate-limited. */
  private async heartbeat(key: CryptoKey, force: boolean): Promise<void> {
    const st = await this.state();
    const t = this.now();
    if (!force && st.lastHeartbeatAt && t - st.lastHeartbeatAt < HEARTBEAT_EVERY_MS) return;
    try {
      const blob = await encryptJson(key, { name: st.deviceName });
      await this.transport.writeDevice(st.deviceId, { ...blob, t });
      // Forget devices that haven't been seen for a long time.
      const all = await this.transport.readDevices();
      for (const [id, rec] of Object.entries(all)) if (t - rec.t > DEVICE_STALE_MS) await this.transport.removeDevice(id);
      await this.patch({ lastHeartbeatAt: t });
    } catch {
      /* a failed heartbeat must never fail a sync */
    }
  }
}
