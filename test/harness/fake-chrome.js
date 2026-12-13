(() => {
  if (window.chrome && window.chrome.storage) return;
  const bc = new BroadcastChannel('fake-chrome-storage');
  const any = new Set();
  const per = { local: new Set(), session: new Set(), sync: new Set() };
  const fire = (area, changes) => {
    for (const cb of [...any]) { try { cb(changes, area); } catch (e) { console.error(e); } }
    for (const cb of [...per[area]]) { try { cb(changes); } catch (e) { console.error(e); } }
  };
  bc.onmessage = (e) => fire(e.data.area, e.data.changes);
  const local = (area) => ({
    async get(keys) {
      const all = Object.keys(localStorage).filter((k) => k.startsWith(area + ':')).map((k) => k.slice(area.length + 1));
      const wanted = keys == null ? all : Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys);
      const out = {};
      for (const k of wanted) { const v = localStorage.getItem(area + ':' + k); if (v !== null) out[k] = JSON.parse(v); }
      return out;
    },
    async set(items) {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        const old = localStorage.getItem(area + ':' + k);
        localStorage.setItem(area + ':' + k, JSON.stringify(v));
        changes[k] = { oldValue: old === null ? undefined : JSON.parse(old), newValue: v };
      }
      fire(area, changes); bc.postMessage({ area, changes });
    },
    async remove(keys) {
      const changes = {};
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        const old = localStorage.getItem(area + ':' + k);
        if (old !== null) { localStorage.removeItem(area + ':' + k); changes[k] = { oldValue: JSON.parse(old) }; }
      }
      if (Object.keys(changes).length) { fire(area, changes); bc.postMessage({ area, changes }); }
    },
    onChanged: { addListener: (cb) => per[area].add(cb), removeListener: (cb) => per[area].delete(cb) },
  });
  const sync = {
    get: (keys) => window.__syncOp('get', keys == null ? null : keys),
    set: (items) => window.__syncOp('set', items),
    remove: (keys) => window.__syncOp('remove', keys),
    onChanged: { addListener: (cb) => per.sync.add(cb), removeListener: (cb) => per.sync.delete(cb) },
  };
  window.__syncChanged = (changes) => fire('sync', changes);
  const noopEvent = { addListener() {}, removeListener() {} };
  window.chrome = {
    runtime: { id: 'fake-extension-id', getURL: (p) => location.origin + '/' + p, onMessage: noopEvent, onInstalled: noopEvent, onStartup: noopEvent, sendMessage: async () => undefined, openOptionsPage: async () => {}, getContexts: async () => [] },
    storage: { local: local('local'), session: local('session'), sync, onChanged: { addListener: (cb) => any.add(cb), removeListener: (cb) => any.delete(cb) } },
    alarms: { create() {}, onAlarm: noopEvent },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
    tabs: { query: async () => { const u = localStorage.getItem('fake:tabUrl'); return u ? [{ id: 1, url: u, active: true }] : []; }, create: async () => {} },
    permissions: { contains: async () => false, request: async () => false },
    scripting: {},
  };
})();
