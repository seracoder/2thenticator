import { useEffect, useMemo, useState } from 'react';
import type { Entry } from '../core/entries';
import { generateEntryCode, type CodeResult } from '../core/otp';

/**
 * Generates current + next codes for all visible entries. Codes are only recomputed when the
 * entry list changes or an entry's time window rolls over - not on every 500 ms UI tick.
 */
export function useCodes(entries: Entry[], now: number): Map<string, CodeResult> {
  const [codes, setCodes] = useState<Map<string, CodeResult>>(() => new Map());

  // Changes only when some entry crosses into a new window (or an HOTP counter moves).
  const windows = entries
    .map((e) => (e.type === 'hotp' ? `h${e.counter ?? 0}` : Math.floor(now / 1000 / (e.period || 30))))
    .join(',');
  const stableEntries = useMemo(() => entries, [entries]);

  useEffect(() => {
    let cancelled = false;
    const t = Date.now();
    void (async () => {
      const map = new Map<string, CodeResult>();
      for (const entry of stableEntries) {
        if (entry.deletedAt) continue;
        try {
          map.set(entry.id, await generateEntryCode(entry, t));
        } catch {
          // invalid secret: leave absent, card shows an error state
        }
      }
      if (!cancelled) setCodes(map);
    })();
    return () => {
      cancelled = true;
    };
  }, [stableEntries, windows]);

  return codes;
}
