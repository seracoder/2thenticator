// Thin async key/value storage over chrome.storage (local + session) with a
// localStorage/sessionStorage fallback so the UI also runs under `vite` dev server
// and in unit tests outside a browser.
type Area = 'local' | 'session';

const hasChrome = typeof chrome !== 'undefined' && !!chrome.storage?.local;

function browserArea(area: Area): Storage | null {
  try {
    if (typeof localStorage === 'undefined' || typeof sessionStorage === 'undefined') return null;
    return area === 'local' ? localStorage : sessionStorage;
  } catch {
    return null;
  }
}

export const storage = {
  async get<T>(area: Area, key: string): Promise<T | undefined> {
    if (hasChrome) {
      const result = await chrome.storage[area].get(key);
      return result[key] as T | undefined;
    }
    const raw = browserArea(area)?.getItem(key);
    if (raw === undefined || raw === null) return undefined;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return undefined;
    }
  },

  async set<T>(area: Area, key: string, value: T): Promise<void> {
    if (hasChrome) {
      await chrome.storage[area].set({ [key]: value });
      return;
    }
    browserArea(area)?.setItem(key, JSON.stringify(value));
  },

  async remove(area: Area, key: string): Promise<void> {
    if (hasChrome) {
      await chrome.storage[area].remove(key);
      return;
    }
    browserArea(area)?.removeItem(key);
  },

  /** Registers a listener for changes to `key` in the local area. Returns an unsubscribe fn. */
  onLocalChange(key: string, cb: (value: unknown) => void): () => void {
    return this.onChange('local', key, cb);
  },

  /** Registers a listener for changes to `key` in the given area. Returns an unsubscribe fn. */
  onChange(area: Area, key: string, cb: (value: unknown) => void): () => void {
    if (!hasChrome) return () => {};
    const listener = (changes: { [key: string]: chrome.storage.StorageChange }) => {
      if (key in changes) cb(changes[key]!.newValue);
    };
    chrome.storage[area].onChanged.addListener(listener);
    return () => chrome.storage[area].onChanged.removeListener(listener);
  },
};

export const isExtension = hasChrome;
