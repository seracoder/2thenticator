import { useEffect, useState } from 'react';
import { loadSyncState, onSyncState } from '../core/sync';
import type { SyncState } from '../core/sync-engine';

/** Live sync state (stored in chrome.storage.local by the engine). `undefined` until loaded or if never used. */
export function useSyncState(): { state: SyncState | undefined; loaded: boolean } {
  const [state, setState] = useState<SyncState | undefined>();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadSyncState().then((s) => {
      if (alive) {
        setState(s);
        setLoaded(true);
      }
    });
    const off = onSyncState((s) => alive && setState(s));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return { state, loaded };
}
