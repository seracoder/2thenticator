// Deterministic merge of two vault snapshots (per-entry last-writer-wins + deletion tombstones).
// merge(a, b) == merge(b, a), merge(x, x) == x, so devices converge no matter the order in which
// they exchange data - and a device that merges and finds nothing new writes nothing (no ping-pong).
import { dupKey, type Entry, type Tombstone, type VaultData } from './entries';

export const TOMBSTONE_TTL_MS = 90 * 86_400_000;
const MAX_TOMBSTONES = 2000;

export interface SyncData {
  entries: Entry[];
  tombstones: Tombstone[];
}

export function toSyncData(data: Pick<VaultData, 'entries' | 'tombstones'>): SyncData {
  return { entries: data.entries, tombstones: data.tombstones ?? [] };
}

function stable(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

/** Order-independent string form, for "did anything change?" comparisons. */
export function canonical(data: SyncData): string {
  const entries = [...data.entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const tombstones = [...data.tombstones].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return stable({ entries, tombstones });
}

export function pruneTombstones(tombstones: Tombstone[], now: number): Tombstone[] {
  const newest = new Map<string, number>();
  for (const t of tombstones) {
    if (now - t.at > TOMBSTONE_TTL_MS) continue;
    if ((newest.get(t.id) ?? -Infinity) < t.at) newest.set(t.id, t.at);
  }
  return [...newest.entries()]
    .map(([id, at]) => ({ id, at }))
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_TOMBSTONES);
}

function newer(a: Entry, b: Entry): Entry {
  let winner: Entry;
  if (a.updatedAt !== b.updatedAt) winner = a.updatedAt > b.updatedAt ? a : b;
  // Same timestamp on different content: pick one deterministically so both devices agree.
  else winner = stable(a) >= stable(b) ? a : b;
  // An HOTP counter that moved backwards would reuse an already-spent code: always keep the highest.
  if (winner.type === 'hotp') {
    const counter = Math.max(a.counter ?? 0, b.counter ?? 0);
    if (counter !== (winner.counter ?? 0)) return { ...winner, counter };
  }
  return winner;
}

export function mergeData(a: SyncData, b: SyncData, now = Date.now()): SyncData {
  const byId = new Map<string, Entry>();
  for (const e of [...a.entries, ...b.entries]) {
    const cur = byId.get(e.id);
    byId.set(e.id, cur ? newer(cur, e) : e);
  }
  const tombstones = pruneTombstones([...a.tombstones, ...b.tombstones], now);
  const dead = new Map(tombstones.map((t) => [t.id, t.at]));
  const entries = [...byId.values()]
    // A purge wins over any copy last edited before it; a later edit (re-added/restored elsewhere) survives.
    .filter((e) => !(dead.has(e.id) && dead.get(e.id)! >= e.updatedAt))
    .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return { entries, tombstones };
}

/**
 * Join: merge this device's entries into a remote vault, but don't duplicate accounts that
 * were added independently on both sides (same type/secret/issuer/label) - keep the remote's.
 */
export function mergeForJoin(remote: SyncData, local: SyncData, now = Date.now()): SyncData {
  const have = new Set(remote.entries.filter((e) => !e.deletedAt).map(dupKey));
  const remoteIds = new Set(remote.entries.map((e) => e.id));
  const extra = local.entries.filter((e) => remoteIds.has(e.id) || e.deletedAt || !have.has(dupKey(e)));
  return mergeData(remote, { entries: extra, tombstones: local.tombstones }, now);
}
