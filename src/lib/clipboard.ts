import { storage, isExtension } from '../platform/storage';
import { sha256Hex } from './clipboard-ops';

/** Chrome delays alarms to >= 30 s, so shorter settings would silently behave like 30 s. */
export const MIN_CLEAR_SECONDS = 30;

/** Writes to the clipboard and schedules the background worker to clear it (it outlives the popup). */
export async function copyWithAutoClear(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }

  const configured =
    (await storage.get<{ clipboardClearSeconds?: number }>('local', 'settings'))?.clipboardClearSeconds ?? 45;
  if (configured <= 0 || !isExtension) return;
  const seconds = Math.max(configured, MIN_CLEAR_SECONDS);
  // Only a hash of the code is handed over, never the code itself.
  void chrome.runtime
    .sendMessage({ type: 'clipboard-clear', hash: await sha256Hex(text), at: Date.now() + seconds * 1000 })
    .catch(() => {});
}
