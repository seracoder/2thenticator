// Fills an OTP code into the best-matching input on the active tab.
// Requires the `activeTab` grant (obtained when the user opens the popup).
import { hostFromUrl, matchSite } from '../core/domain';
import type { Entry } from '../core/entries';

export interface AutofillResult {
  ok: boolean;
  reason?: 'no-tab' | 'no-input' | 'blocked' | 'mismatch';
  /** The page's hostname - set on `mismatch` so the UI can show it. */
  host?: string;
}

/** Hostname of the active tab (http/https only), or null. Needs activeTab, i.e. the popup is open. */
export async function activeTabHost(): Promise<string | null> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query) return null;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return hostFromUrl(tab?.url);
  } catch {
    return null;
  }
}

/**
 * Fills `code` into the page. When the entry knows its website and the page is on a different
 * one, nothing is filled and `mismatch` is returned unless `force` is set - a one-time code
 * typed into a look-alike domain is exactly what phishing kits harvest.
 */
export async function autofillCode(
  code: string,
  entry?: Pick<Entry, 'domain' | 'issuer'>,
  force = false,
): Promise<AutofillResult> {
  if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.scripting) {
    return { ok: false, reason: 'blocked' };
  }
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = tab?.id;
    const host = hostFromUrl(tab?.url);
    if (!tabId || !host) return { ok: false, reason: 'no-tab' };

    if (entry && !force && matchSite(entry, host) === 'mismatch') {
      return { ok: false, reason: 'mismatch', host };
    }

    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: (c: string) =>
        (window as unknown as { __twothFill?: (code: string) => { ok: boolean; reason?: string } }).__twothFill?.(c) ?? {
          ok: false,
          reason: 'no-result',
        },
      args: [code],
    });
    const result = results[0]?.result as AutofillResult | undefined;
    return result ?? { ok: false, reason: 'no-input' };
  } catch {
    return { ok: false, reason: 'blocked' };
  }
}
