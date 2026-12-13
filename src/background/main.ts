// MV3 service worker: auto-lock enforcement, toolbar badge countdown,
// and the delayed clipboard clear that must outlive the popup.
import { storage } from '../platform/storage';
import { clearClipboard } from '../lib/clipboard-ops';
import { getSyncEngine } from '../core/sync';

const ALARM_LOCK = 'lock-check';
const ALARM_BADGE = 'badge-update';
const ALARM_CLIPBOARD = 'clipboard-clear';
const ALARM_SYNC = 'sync-pull';
const ALARM_SYNC_RETRY = 'sync-retry';
const PENDING_CLIPBOARD = 'pendingClipboardClear';

/** Ask the sync engine for a pass. Cheap no-op when sync is off; requests that overlap are coalesced. */
function requestSync(): void {
  const engine = getSyncEngine();
  if (!engine) return;
  void engine
    .request()
    .then(async () => {
      // Browser sync rate-limits writes; try again in a minute (the 15-minute pull is too slow for that).
      const st = await engine.state();
      if (st.status === 'error' && st.errorCode === 'ratelimit') void chrome.alarms.create(ALARM_SYNC_RETRY, { delayInMinutes: 1 });
    })
    .catch(() => {});
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.alarms.create(ALARM_LOCK, { periodInMinutes: 1 });
  void chrome.alarms.create(ALARM_BADGE, { periodInMinutes: 1 / 12 }); // 5s - clamped to 30s in stable Chrome
  void chrome.alarms.create(ALARM_SYNC, { periodInMinutes: 15 }); // safety net for missed change events
  updateBadge().catch(() => {});
  requestSync();
});

chrome.runtime.onStartup?.addListener(() => {
  updateBadge().catch(() => {});
  requestSync();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_LOCK) {
    void enforceLock();
  } else if (alarm.name === ALARM_BADGE) {
    void updateBadge();
  } else if (alarm.name === ALARM_CLIPBOARD) {
    void clearClipboardIfMine();
  } else if (alarm.name === ALARM_SYNC || alarm.name === ALARM_SYNC_RETRY) {
    requestSync();
  }
});

chrome.runtime.onMessage.addListener((message, sender) => {
  // Only our own extension pages may schedule a clear.
  if (sender.id === chrome.runtime.id && message?.type === 'clipboard-clear' && typeof message.hash === 'string') {
    const at = Number(message.at) || Date.now() + 45_000;
    // Session storage: RAM only, and only the SHA-256 of the code is kept.
    void storage.set('session', PENDING_CLIPBOARD, { hash: message.hash, at });
    void chrome.alarms.create(ALARM_CLIPBOARD, { when: at });
  }
  return false; // no async response
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && 'settings' in changes) void updateBadge();
  if (area === 'session' && 'sessionKey' in changes) {
    void updateBadge();
    if (changes.sessionKey?.newValue) requestSync(); // just unlocked: catch up with other devices
  }
  // The vault changed here, or another device pushed a new snapshot through browser sync.
  if (area === 'local' && 'vault' in changes) requestSync();
  if (area === 'sync' && Object.keys(changes).some((k) => k.startsWith('2th.'))) requestSync();
});

async function enforceLock(): Promise<void> {
  const session = await storage.get<{ key: string; lockAt: number }>('session', 'sessionKey');
  if (session?.lockAt && session.lockAt !== 0 && Date.now() > session.lockAt) {
    // Same effect as lockVault(): every open extension page notices via the storage change event.
    await chrome.storage.session.remove('sessionKey');
    await chrome.storage.local.remove('persistedKey');
    await updateBadge();
  }
}

async function updateBadge(): Promise<void> {
  const settings = await storage.get<{ badgeCountdown?: boolean }>('local', 'settings');
  if (!settings?.badgeCountdown) {
    await chrome.action.setBadgeText({ text: '' });
    return;
  }
  const session = await storage.get<{ key: string; lockAt: number }>('session', 'sessionKey');
  if (!session) {
    await chrome.action.setBadgeText({ text: '🔒' });
    await chrome.action.setBadgeBackgroundColor({ color: '#5b2ee5' });
    return;
  }
  // Period is unknowable here without decrypting the vault; show seconds until the
  // next 30s boundary - right for the overwhelming majority of entries.
  const remaining = 30 - (Math.floor(Date.now() / 1000) % 30);
  await chrome.action.setBadgeText({ text: String(remaining) });
  await chrome.action.setBadgeBackgroundColor({ color: '#6d4aff' });
}

async function clearClipboardIfMine(): Promise<void> {
  const pending = await storage.get<{ hash: string; at: number }>('session', PENDING_CLIPBOARD);
  if (!pending) return;
  await storage.remove('session', PENDING_CLIPBOARD);

  // Reading the clipboard needs the optional `clipboardRead` permission (requested in Security).
  // With it we clear only if the clipboard still holds the code; without it we clear blindly.
  const canRead = await chrome.permissions.contains({ permissions: ['clipboardRead'] }).catch(() => false);

  try {
    if (typeof chrome.offscreen?.createDocument === 'function') {
      await ensureOffscreen();
      await chrome.runtime.sendMessage({ target: 'offscreen', type: 'clear-clipboard', hash: pending.hash, canRead });
      await chrome.offscreen.closeDocument().catch(() => {});
    } else if (typeof document !== 'undefined') {
      // Firefox: the background page has a DOM, no offscreen document needed.
      await clearClipboard(pending.hash, canRead);
    }
  } catch {
    /* best effort */
  }
}

async function ensureOffscreen(): Promise<void> {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType] });
  if (contexts.length > 0) return;
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['CLIPBOARD' as chrome.offscreen.Reason],
    justification: 'Clear a copied one-time code from the clipboard after a delay.',
  });
}
