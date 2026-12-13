// Offscreen document (reason: CLIPBOARD). The service worker can't touch the clipboard,
// so it asks this page to clear it. Only the background worker may message us.
import { clearClipboard } from '../lib/clipboard-ops';

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || message?.target !== 'offscreen' || message?.type !== 'clear-clipboard') {
    return false;
  }
  void clearClipboard(message.hash ?? null, !!message.canRead)
    .then((cleared) => sendResponse({ cleared }))
    .catch(() => sendResponse({ cleared: false }));
  return true; // async response
});
