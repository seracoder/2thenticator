// DOM-based clipboard helpers. Used by the offscreen document (Chrome MV3 service workers have
// no clipboard access) and by Firefox's background page, which has a DOM of its own.

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text) as BufferSource);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function withTextarea<T>(fn: (ta: HTMLTextAreaElement) => T): T {
  const ta = document.createElement('textarea');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  try {
    return fn(ta);
  } finally {
    ta.remove();
  }
}

/** Reads the clipboard via paste. Needs the `clipboardRead` permission; returns null if unavailable. */
export function readClipboard(): string | null {
  return withTextarea((ta) => {
    ta.focus();
    const ok = document.execCommand('paste');
    return ok ? ta.value : null;
  });
}

/** Overwrites the clipboard with a single space (an empty selection can't be copied reliably). */
export function overwriteClipboard(): boolean {
  return withTextarea((ta) => {
    ta.value = ' ';
    ta.select();
    return document.execCommand('copy');
  });
}

/**
 * Clears the clipboard. With `expectedHash` and read access, only if it still holds that value
 * (so something the user copied afterwards is never wiped). Without read access it is a blind clear.
 */
export async function clearClipboard(expectedHash: string | null, canRead: boolean): Promise<boolean> {
  if (expectedHash && canRead) {
    const current = readClipboard();
    if (current === null) return false; // couldn't verify -> don't risk wiping something else
    if ((await sha256Hex(current)) !== expectedHash) return false; // user copied something else
  }
  return overwriteClipboard();
}
