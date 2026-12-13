// Wiring of the sync engine to the real extension: the actual vault, chrome.storage.sync,
// and chrome.storage.local for the (non-secret) sync state.
import { storage } from '../platform/storage';
import { ChromeSyncTransport, syncAvailable } from '../platform/sync-transport';
import { SyncEngine, type StateStore, type SyncState, type VaultPort } from './sync-engine';
import { adoptRemoteVault, getKey, getVaultFile, readVault, vaultKdf, withVaultLock, writeVaultData } from './vault';

const STATE_KEY = 'sync';

export const syncStateStore: StateStore = {
  load: () => storage.get<SyncState>('local', STATE_KEY),
  save: (state) => storage.set('local', STATE_KEY, state),
};

export const vaultPort: VaultPort = {
  getFile: async () => {
    const file = await getVaultFile();
    return file ? { salt: file.salt, kdf: vaultKdf(file), updatedAt: file.updatedAt } : undefined;
  },
  getKey,
  readData: readVault,
  writeData: async (data) => void (await writeVaultData(data)),
  adoptRemote: adoptRemoteVault,
  lock: withVaultLock,
};

/** "Brave on Windows"-style label. Shown to you only (it is stored encrypted in sync storage). */
export function defaultDeviceName(): string {
  if (typeof navigator === 'undefined') return 'This device';
  const nav = navigator as Navigator & { brave?: unknown; userAgentData?: { platform?: string } };
  const ua = nav.userAgent || '';
  const browser = nav.brave ? 'Brave' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Vivaldi/.test(ua) ? 'Vivaldi' : 'Chrome';
  const os = nav.userAgentData?.platform || (/Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'device');
  return `${browser} on ${os}`;
}

let engine: SyncEngine | null = null;

/** The engine, or null where chrome.storage.sync doesn't exist (e.g. plain web page, tests). */
export function getSyncEngine(): SyncEngine | null {
  if (!syncAvailable()) return null;
  engine ??= new SyncEngine({
    port: vaultPort,
    transport: new ChromeSyncTransport(),
    store: syncStateStore,
    defaultDeviceName: () => 'This device',
  });
  return engine;
}

/** Gives the device a recognisable name the first time sync is used (UI contexts know the browser better). */
export async function ensureDeviceName(e: SyncEngine): Promise<void> {
  const st = await e.state();
  // A short id suffix tells two identical machines ("Chrome on Windows") apart in the device list.
  if (st.deviceName === 'This device') await e.setDeviceName(`${defaultDeviceName()} (${st.deviceId.slice(0, 4)})`);
}

export function loadSyncState(): Promise<SyncState | undefined> {
  return storage.get<SyncState>('local', STATE_KEY);
}

export function onSyncState(cb: (state: SyncState | undefined) => void): () => void {
  return storage.onLocalChange(STATE_KEY, (v) => cb(v as SyncState | undefined));
}
