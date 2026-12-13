import { create } from 'zustand';
import type { Entry } from '../core/entries';
import { makeEntry } from '../core/entries';
import {
  createVault,
  isUnlocked,
  withVaultLock,
  lockVault,
  readVault,
  touchActivity,
  unlockVault,
  vaultExists,
  writeEntries,
} from '../core/vault';
import { storage } from '../platform/storage';

export type VaultStatus = 'loading' | 'setup' | 'locked' | 'unlocked';

interface VaultState {
  status: VaultStatus;
  entries: Entry[];
  init: () => Promise<void>;
  checkLock: () => Promise<void>;
  setup: (password: string) => Promise<void>;
  unlock: (password: string) => Promise<void>;
  lock: () => Promise<void>;
  reload: () => Promise<void>;
  mutate: (fn: (entries: Entry[]) => Entry[]) => Promise<void>;
  addEntry: (partial: Partial<Entry> & { secret: string }) => Promise<Entry>;
  addEntries: (newEntries: Entry[]) => Promise<void>;
  updateEntry: (id: string, patch: Partial<Entry>) => Promise<void>;
  softDelete: (id: string) => Promise<void>;
  restore: (id: string) => Promise<void>;
  purge: (id: string) => Promise<void>;
  emptyTrash: () => Promise<void>;
  reorder: (draggedId: string, targetId: string) => Promise<void>;
  moveEntry: (id: string, direction: -1 | 1) => Promise<void>;
  bumpHotpCounter: (id: string) => Promise<void>;
}

/** updatedAt of the last vault file THIS page wrote, so we can ignore the echo of our own writes. */
let lastOwnWrite = 0;
/** Serialises mutations inside this page; across pages we re-read the vault before every write. */
let queue: Promise<unknown> = Promise.resolve();
let watching = false;

/** Ordering used by drag-and-drop / move up-down: pinned first, then custom order. */
function displayOrder(all: Entry[]): Entry[] {
  return all
    .filter((e) => !e.deletedAt)
    .sort((a, b) => (a.favorite === b.favorite ? a.order - b.order : a.favorite ? -1 : 1));
}

function applyOrder(all: Entry[], sorted: Entry[]): Entry[] {
  const orderById = new Map(sorted.map((e, i) => [e.id, i]));
  const now = Date.now();
  // Only entries whose position changed get a new updatedAt, so a reorder syncs without touching the rest.
  return all.map((e) =>
    orderById.has(e.id) && e.order !== orderById.get(e.id) ? { ...e, order: orderById.get(e.id)!, updatedAt: now } : e,
  );
}

export const useVault = create<VaultState>((set, get) => {
  /** Keeps every open page consistent: other pages' edits show up, and a lock anywhere locks everywhere. */
  const watch = () => {
    if (watching) return;
    watching = true;
    storage.onLocalChange('vault', (value) => {
      const file = value as { updatedAt?: number } | undefined;
      if (!file) {
        set({ status: 'setup', entries: [] }); // vault was reset in another page
        return;
      }
      if (get().status === 'unlocked' && file.updatedAt !== lastOwnWrite) void get().reload().catch(() => get().checkLock());
    });
    storage.onChange('session', 'sessionKey', () => void get().checkLock());
  };

  return {
    status: 'loading',
    entries: [],

    init: async () => {
      watch();
      if (!(await vaultExists())) {
        set({ status: 'setup' });
        return;
      }
      if (await isUnlocked()) {
        const data = await readVault();
        set({ status: 'unlocked', entries: data.entries });
      } else {
        set({ status: 'locked' });
      }
    },

    checkLock: async () => {
      const unlocked = await isUnlocked();
      if (get().status === 'unlocked' && !unlocked) {
        set({ status: 'locked', entries: [] });
      } else if (get().status === 'locked' && unlocked) {
        // unlocked in another page (e.g. the popup) - pick it up
        const data = await readVault();
        set({ status: 'unlocked', entries: data.entries });
      }
    },

    setup: async (password) => {
      await createVault(password);
      const data = await readVault();
      set({ status: 'unlocked', entries: data.entries });
    },

    unlock: async (password) => {
      await unlockVault(password);
      const data = await readVault();
      set({ status: 'unlocked', entries: data.entries });
    },

    lock: async () => {
      await lockVault();
      set({ status: 'locked', entries: [] });
    },

    reload: async () => {
      const data = await readVault();
      set({ entries: data.entries });
    },

    mutate: (fn) => {
      const run = async () => {
        try {
          // The lock also excludes the background sync worker, which writes merged data to the same
          // vault. Always start from what is stored now, not from this page's possibly stale copy.
          const next = await withVaultLock(async () => {
            const current = (await readVault()).entries;
            const result = fn(current);
            lastOwnWrite = await writeEntries(result);
            return result;
          });
          await touchActivity();
          set({ entries: next });
        } catch (err) {
          if (err instanceof Error && /locked/i.test(err.message)) set({ status: 'locked', entries: [] });
          throw err;
        }
      };
      const result = queue.then(run, run);
      queue = result.catch(() => undefined);
      return result;
    },

    addEntry: async (partial) => {
      const entry = makeEntry(partial);
      await get().mutate((entries) => [...entries, entry]);
      return entry;
    },

    addEntries: async (newEntries) => {
      await get().mutate((entries) => [...entries, ...newEntries]);
    },

    updateEntry: async (id, patch) => {
      await get().mutate((entries) =>
        entries.map((e) => (e.id === id ? { ...e, ...patch, updatedAt: Date.now() } : e)),
      );
    },

    softDelete: async (id) => {
      await get().mutate((entries) =>
        entries.map((e) => (e.id === id ? { ...e, deletedAt: Date.now(), updatedAt: Date.now(), favorite: false } : e)),
      );
    },

    restore: async (id) => {
      await get().mutate((entries) =>
        entries.map((e) => (e.id === id ? { ...e, deletedAt: null, updatedAt: Date.now() } : e)),
      );
    },

    purge: async (id) => {
      await get().mutate((entries) => entries.filter((e) => e.id !== id));
    },

    emptyTrash: async () => {
      await get().mutate((entries) => entries.filter((e) => e.deletedAt === null));
    },

    reorder: async (draggedId, targetId) => {
      if (draggedId === targetId) return;
      await get().mutate((all) => {
        const sorted = displayOrder(all);
        const from = sorted.findIndex((e) => e.id === draggedId);
        const to = sorted.findIndex((e) => e.id === targetId);
        if (from < 0 || to < 0) return all;
        sorted.splice(to, 0, sorted.splice(from, 1)[0]!);
        return applyOrder(all, sorted);
      });
    },

    /** Keyboard-friendly alternative to drag-and-drop. */
    moveEntry: async (id, direction) => {
      await get().mutate((all) => {
        const sorted = displayOrder(all);
        const from = sorted.findIndex((e) => e.id === id);
        const to = from + direction;
        if (from < 0 || to < 0 || to >= sorted.length) return all;
        // Pinned and unpinned entries keep their separate blocks.
        if (sorted[from]!.favorite !== sorted[to]!.favorite) return all;
        sorted.splice(to, 0, sorted.splice(from, 1)[0]!);
        return applyOrder(all, sorted);
      });
    },

    bumpHotpCounter: async (id) => {
      await get().mutate((entries) =>
        entries.map((e) =>
          e.id === id && e.type === 'hotp' ? { ...e, counter: (e.counter ?? 0) + 1, updatedAt: Date.now() } : e,
        ),
      );
    },
  };
});
