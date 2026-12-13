import { beforeEach, describe, expect, it } from 'vitest';
import { useVault } from '../src/state/vault-store';
import { createVault, lockVault, readVault, resetVault, writeEntries } from '../src/core/vault';
import { storage } from '../src/platform/storage';
import { makeEntry } from '../src/core/entries';

const entry = (issuer: string, order = 0) => makeEntry({ issuer, secret: 'JBSWY3DPEHPK3PXP', order });

beforeEach(async () => {
  await resetVault();
  await createVault('store-test-pass-1');
  useVault.setState({ status: 'unlocked', entries: [] });
});

describe('vault store', () => {
  it('does not overwrite entries another page wrote (regression: stale-state data loss)', async () => {
    await useVault.getState().addEntry({ issuer: 'FromPopup', secret: 'JBSWY3DPEHPK3PXP' });
    expect(useVault.getState().entries).toHaveLength(1);

    // Another extension page adds an entry; THIS page's in-memory copy is now stale.
    const current = (await readVault()).entries;
    await writeEntries([...current, entry('FromManagerTab')]);
    expect(useVault.getState().entries).toHaveLength(1); // stale on purpose

    await useVault.getState().addEntry({ issuer: 'ThirdOne', secret: 'GEZDGNBVGY3TQOJQ' });
    const stored = (await readVault()).entries.map((e) => e.issuer).sort();
    expect(stored).toEqual(['FromManagerTab', 'FromPopup', 'ThirdOne']);
  });

  it('serialises concurrent mutations from one page', async () => {
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => useVault.getState().addEntry({ issuer: `E${i}`, secret: 'JBSWY3DPEHPK3PXP' })),
    );
    expect((await readVault()).entries).toHaveLength(8);
  });

  it('flips to locked when another page locks the vault', async () => {
    await lockVault();
    await useVault.getState().checkLock();
    expect(useVault.getState().status).toBe('locked');
    expect(useVault.getState().entries).toEqual([]);
  });

  it('flips to locked (not a crash) when a write finds the vault locked', async () => {
    await storage.remove('session', 'sessionKey');
    await expect(useVault.getState().addEntry({ issuer: 'x', secret: 'JBSWY3DPEHPK3PXP' })).rejects.toThrow(/locked/i);
    expect(useVault.getState().status).toBe('locked');
  });

  it('moves entries up/down without crossing the pinned boundary', async () => {
    const s = useVault.getState();
    const a = await s.addEntry({ issuer: 'A', secret: 'JBSWY3DPEHPK3PXP', order: 1 });
    const b = await s.addEntry({ issuer: 'B', secret: 'JBSWY3DPEHPK3PXP', order: 2 });
    const c = await s.addEntry({ issuer: 'C', secret: 'JBSWY3DPEHPK3PXP', order: 3 });
    await s.moveEntry(c.id, -1);
    const order = () => [...useVault.getState().entries].sort((x, y) => x.order - y.order).map((e) => e.issuer);
    expect(order()).toEqual(['A', 'C', 'B']);
    await s.moveEntry(a.id, -1); // already first: no-op
    expect(order()).toEqual(['A', 'C', 'B']);
    await s.updateEntry(b.id, { favorite: true }); // pinned entries sort first
    await s.moveEntry(a.id, -1); // would cross into the pinned block: refused
    expect(order()).toEqual(['A', 'C', 'B']);
  });

  it('bumps an HOTP counter', async () => {
    const e = await useVault.getState().addEntry({ issuer: 'H', secret: 'JBSWY3DPEHPK3PXP', type: 'hotp', counter: 4 });
    await useVault.getState().bumpHotpCounter(e.id);
    expect(useVault.getState().entries.find((x) => x.id === e.id)?.counter).toBe(5);
  });
});
