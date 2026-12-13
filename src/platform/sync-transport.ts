// Transport over chrome.storage.sync - the browser's own extension-sync (Chrome Sync, Edge Sync,
// Brave Sync, ...). A snapshot is split into <= 7 000-char chunks to fit the 8 KiB per-item limit.
//
//   "2th.meta"            -> SyncMeta (generation id, chunk count, KDF, salt, ...)
//   "2th.c.<gen>.<i>"     -> payload chunk i of that generation
//   "2th.dev.<deviceId>"  -> encrypted device heartbeat
//
// Writes set the new chunks + meta in ONE atomic call, then delete the previous generation's
// chunks; readers verify the chunk count/length and retry, so a half-written snapshot is never used.
import { validateMeta, type Snapshot, type SyncMeta } from '../core/sync-codec';

export const SYNC_QUOTA_BYTES = 102_400; // total per extension (JSON of values + key lengths)
export const SYNC_ITEM_QUOTA_BYTES = 8_192; // per item (Chrome)
export const SYNC_MAX_ITEMS = 512;
const CHUNK_CHARS = 7_000;
const PREFIX = '2th.';
const META_KEY = `${PREFIX}meta`;
const chunkKey = (gen: string, i: number) => `${PREFIX}c.${gen}.${i}`;
const deviceKey = (id: string) => `${PREFIX}dev.${id}`;

export class SyncQuotaError extends Error {
  constructor(public readonly needed: number, public readonly quota: number) {
    super(`Too large for browser sync (${Math.ceil(needed / 1024)} KB needed, ${Math.floor(quota / 1024)} KB available)`);
    this.name = 'SyncQuotaError';
  }
}

/** Browser sync allows ~120 writes/minute and 1 800/hour; exceeding it is temporary. */
export class SyncRateLimitError extends Error {
  constructor() {
    super('Browser sync is limiting how fast we can write. It will retry shortly.');
    this.name = 'SyncRateLimitError';
  }
}

/** Maps chrome.storage errors to our typed errors (quota != rate limit, though both say "quota"). */
function mapStorageError(err: unknown, finalBytes: number): unknown {
  const msg = err instanceof Error ? err.message : String(err);
  if (/WRITE_OPERATIONS/i.test(msg)) return new SyncRateLimitError();
  if (/quota/i.test(msg)) return new SyncQuotaError(finalBytes, SYNC_QUOTA_BYTES);
  return err;
}

export interface DeviceRecord {
  iv: string;
  ct: string;
  /** Plain timestamp so stale records can be pruned without decrypting. */
  t: number;
}

export interface SyncUsage {
  used: number;
  quota: number;
}

export interface SyncTransport {
  readMeta(): Promise<SyncMeta | null>;
  readSnapshot(): Promise<Snapshot | null>;
  writeSnapshot(snapshot: Snapshot): Promise<void>;
  clearAll(): Promise<void>;
  usage(): Promise<SyncUsage>;
  readDevices(): Promise<Record<string, DeviceRecord>>;
  writeDevice(id: string, record: DeviceRecord): Promise<void>;
  removeDevice(id: string): Promise<void>;
  /** Fires when something under the 2th.* prefix changes (this device's own writes included). */
  onChange(cb: () => void): () => void;
}

/** The subset of chrome.storage.sync we use (also implemented by the in-memory fake in tests). */
export interface SyncArea {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  getBytesInUse?(keys?: string | string[] | null): Promise<number>;
  onChanged: {
    addListener(cb: (changes: Record<string, unknown>) => void): void;
    removeListener(cb: (changes: Record<string, unknown>) => void): void;
  };
}

function itemBytes(key: string, value: unknown): number {
  return key.length + JSON.stringify(value).length;
}

export class ChromeSyncTransport implements SyncTransport {
  constructor(
    private readonly area: SyncArea = chrome.storage.sync as unknown as SyncArea,
    private readonly retryDelayMs = 150,
  ) {}

  private async all(): Promise<Record<string, unknown>> {
    return this.area.get(null);
  }

  async readMeta(): Promise<SyncMeta | null> {
    const got = await this.area.get(META_KEY);
    return got[META_KEY] === undefined ? null : validateMeta(got[META_KEY]);
  }

  async readSnapshot(): Promise<Snapshot | null> {
    // A writer may replace the generation between our two reads; retry a few times.
    for (let attempt = 0; attempt < 4; attempt++) {
      const meta = await this.readMeta();
      if (!meta) return null;
      const keys = Array.from({ length: meta.n }, (_, i) => chunkKey(meta.gen, i));
      const got = await this.area.get(keys);
      const parts = keys.map((k) => got[k]);
      if (parts.every((p) => typeof p === 'string')) {
        const payload = (parts as string[]).join('');
        if (payload.length === meta.len) return { meta, payload };
      }
      await new Promise((r) => setTimeout(r, this.retryDelayMs * (attempt + 1)));
    }
    throw new Error('Synced data is incomplete (still being written by another device?)');
  }

  async writeSnapshot(snapshot: Snapshot): Promise<void> {
    const chunks: string[] = [];
    for (let i = 0; i < snapshot.payload.length; i += CHUNK_CHARS) chunks.push(snapshot.payload.slice(i, i + CHUNK_CHARS));
    const meta: SyncMeta = { ...snapshot.meta, n: chunks.length, len: snapshot.payload.length };
    const items: Record<string, unknown> = { [META_KEY]: meta };
    chunks.forEach((c, i) => (items[chunkKey(meta.gen, i)] = c));

    const existing = await this.all();
    const bytes = (o: Record<string, unknown>) => Object.entries(o).reduce((n, [k, v]) => n + itemBytes(k, v), 0);
    // Previous generation's chunks (the meta key is simply overwritten).
    const oldChunkKeys = Object.keys(existing).filter((k) => k.startsWith(`${PREFIX}c.`) && !(k in items));
    const oldChunks = Object.fromEntries(oldChunkKeys.map((k) => [k, existing[k]]));
    const overwritten = Object.fromEntries(Object.keys(items).filter((k) => k in existing).map((k) => [k, existing[k]]));

    const incoming = bytes(items);
    const peak = bytes(existing) - bytes(overwritten) + incoming; // old + new coexisting
    const final = peak - bytes(oldChunks);
    const peakCount = Object.keys(existing).length - Object.keys(overwritten).length + Object.keys(items).length;

    if (final > SYNC_QUOTA_BYTES) throw new SyncQuotaError(final, SYNC_QUOTA_BYTES);

    let removedFirst = false;
    if (peak > SYNC_QUOTA_BYTES || peakCount > SYNC_MAX_ITEMS) {
      // The two generations can't coexist: free the old one first (readers briefly see "incomplete" and retry).
      if (oldChunkKeys.length) await this.area.remove(oldChunkKeys).catch((e) => Promise.reject(mapStorageError(e, final)));
      removedFirst = true;
    }
    try {
      await this.area.set(items);
    } catch (err) {
      throw mapStorageError(err, final);
    }
    if (!removedFirst && oldChunkKeys.length) await this.area.remove(oldChunkKeys).catch(() => undefined);
  }

  async clearAll(): Promise<void> {
    const keys = Object.keys(await this.all()).filter((k) => k.startsWith(PREFIX));
    if (keys.length) await this.area.remove(keys);
  }

  async usage(): Promise<SyncUsage> {
    const all = await this.all();
    const used = Object.entries(all).reduce((n, [k, v]) => n + itemBytes(k, v), 0);
    return { used, quota: SYNC_QUOTA_BYTES };
  }

  async readDevices(): Promise<Record<string, DeviceRecord>> {
    const all = await this.all();
    const out: Record<string, DeviceRecord> = {};
    for (const [k, v] of Object.entries(all)) {
      const rec = v as Partial<DeviceRecord> | undefined;
      if (k.startsWith(`${PREFIX}dev.`) && rec && typeof rec.iv === 'string' && typeof rec.ct === 'string' && typeof rec.t === 'number') {
        out[k.slice(`${PREFIX}dev.`.length)] = rec as DeviceRecord;
      }
    }
    return out;
  }

  async writeDevice(id: string, record: DeviceRecord): Promise<void> {
    await this.area.set({ [deviceKey(id)]: record });
  }

  async removeDevice(id: string): Promise<void> {
    await this.area.remove(deviceKey(id));
  }

  onChange(cb: () => void): () => void {
    const listener = (changes: Record<string, unknown>) => {
      if (Object.keys(changes).some((k) => k.startsWith(PREFIX))) cb();
    };
    this.area.onChanged.addListener(listener);
    return () => this.area.onChanged.removeListener(listener);
  }
}

export function syncAvailable(): boolean {
  return typeof chrome !== 'undefined' && !!chrome.storage?.sync;
}
