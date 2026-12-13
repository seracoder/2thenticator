import { describe, expect, it } from 'vitest';
import { ChromeSyncTransport, SyncQuotaError } from '../src/platform/sync-transport';
import type { Snapshot } from '../src/core/sync-codec';
import { TEST_KDF, FakeSyncArea } from './helpers/sync-fakes';

const rand = (n: number) => {
  let out = '';
  while (out.length < n) out += btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(30_000))));
  return out.slice(0, n);
};
const snap = (payload: string, gen = Math.random().toString(36).slice(2, 8)): Snapshot => ({
  payload,
  meta: { v: 1, vaultId: 'v', gen, n: 0, len: payload.length, kdf: TEST_KDF, salt: 's', iv: 'i', rev: 1, updatedAt: 1, writer: 'w' },
});

describe('ChromeSyncTransport', () => {
  it('splits a large payload into chunks that respect the 8 KiB per-item limit, and reassembles it', async () => {
    const area = new FakeSyncArea(); // throws if any item exceeds Chrome's limit
    const t = new ChromeSyncTransport(area, 1);
    const payload = rand(40_000);
    await t.writeSnapshot(snap(payload));
    const chunkKeys = Object.keys(area.data).filter((k) => k.includes('.c.'));
    expect(chunkKeys.length).toBeGreaterThanOrEqual(6);
    const back = await t.readSnapshot();
    expect(back!.payload).toBe(payload);
    expect(back!.meta.n).toBe(chunkKeys.length);
  });

  it('replaces the previous generation and leaves no orphaned chunks', async () => {
    const area = new FakeSyncArea();
    const t = new ChromeSyncTransport(area, 1);
    await t.writeSnapshot(snap(rand(30_000)));
    const second = rand(9_000);
    await t.writeSnapshot(snap(second));
    expect((await t.readSnapshot())!.payload).toBe(second);
    expect(Object.keys(area.data).filter((k) => k.includes('.c.'))).toHaveLength(2);
  });

  it('writes a snapshot when old + new cannot coexist but the new one fits alone', async () => {
    const area = new FakeSyncArea();
    const t = new ChromeSyncTransport(area, 1);
    await t.writeSnapshot(snap(rand(60_000)));
    const next = rand(60_000); // 60 + 60 KB > 100 KB while both exist, 60 KB alone is fine
    await t.writeSnapshot(snap(next));
    expect((await t.readSnapshot())!.payload).toBe(next);
  });

  it('refuses (and does not touch the existing snapshot) when the new one can never fit', async () => {
    const area = new FakeSyncArea();
    const t = new ChromeSyncTransport(area, 1);
    const good = rand(20_000);
    await t.writeSnapshot(snap(good));
    await expect(t.writeSnapshot(snap(rand(120_000)))).rejects.toBeInstanceOf(SyncQuotaError);
    expect((await t.readSnapshot())!.payload).toBe(good); // still intact
  });

  it('never returns a half-written snapshot (missing chunk -> retries, then errors)', async () => {
    const area = new FakeSyncArea();
    const t = new ChromeSyncTransport(area, 1);
    await t.writeSnapshot(snap(rand(20_000)));
    const victim = Object.keys(area.data).find((k) => k.includes('.c.'))!;
    delete area.data[victim];
    await expect(t.readSnapshot()).rejects.toThrow(/incomplete/i);
  });

  it('reports usage, lists/removes devices and clears only its own keys', async () => {
    const area = new FakeSyncArea();
    area.data['someone-elses-key'] = 'keep me';
    const t = new ChromeSyncTransport(area, 1);
    await t.writeSnapshot(snap(rand(10_000)));
    await t.writeDevice('d1', { iv: 'a', ct: 'b', t: 5 });
    expect((await t.usage()).used).toBeGreaterThan(10_000);
    expect(Object.keys(await t.readDevices())).toEqual(['d1']);
    await t.removeDevice('d1');
    expect(await t.readDevices()).toEqual({});
    await t.clearAll();
    expect(await t.readMeta()).toBeNull();
    expect(area.data['someone-elses-key']).toBe('keep me');
  });

  it('notifies on 2th.* changes only', async () => {
    const area = new FakeSyncArea();
    const t = new ChromeSyncTransport(area, 1);
    let n = 0;
    const off = t.onChange(() => n++);
    await area.set({ unrelated: 1 });
    expect(n).toBe(0);
    await t.writeSnapshot(snap(rand(100)));
    expect(n).toBeGreaterThan(0);
    off();
  });
});
