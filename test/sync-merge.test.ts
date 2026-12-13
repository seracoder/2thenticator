import { describe, expect, it } from 'vitest';
import { canonical, mergeData, mergeForJoin, pruneTombstones, TOMBSTONE_TTL_MS, type SyncData } from '../src/core/sync-merge';
import { makeTestEntry as e } from './helpers/sync-fakes';

const D = (entries: ReturnType<typeof e>[], tombstones: { id: string; at: number }[] = []): SyncData => ({ entries, tombstones });
const NOW = 1_000_000;

describe('sync merge', () => {
  it('keeps the newer version of an entry and unions the rest', () => {
    const a = D([e('GitHub', 10, { label: 'old' }), e('Only-A', 5)]);
    const b = D([e('GitHub', 20, { label: 'new' }), e('Only-B', 5)]);
    const m = mergeData(a, b, NOW);
    expect(m.entries.map((x) => x.issuer).sort()).toEqual(['GitHub', 'Only-A', 'Only-B']);
    expect(m.entries.find((x) => x.issuer === 'GitHub')!.label).toBe('new');
  });

  it('is commutative, idempotent, and associative (so devices converge in any order)', () => {
    const rnd = (() => { let s = 7; return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31); })();
    const gen = (): SyncData => D(
      Array.from({ length: 6 }, (_, i) => e(`I${Math.floor(rnd() * 8)}`, Math.floor(rnd() * 50), { id: `id${Math.floor(rnd() * 8)}`, label: `l${i}` })).filter((x, i, arr) => arr.findIndex((y) => y.id === x.id) === i),
      rnd() > 0.5 ? [{ id: `id${Math.floor(rnd() * 8)}`, at: Math.floor(rnd() * 60) }] : [],
    );
    for (let i = 0; i < 60; i++) {
      const [x, y, z] = [gen(), gen(), gen()];
      expect(canonical(mergeData(x, y, NOW))).toBe(canonical(mergeData(y, x, NOW)));
      expect(canonical(mergeData(x, x, NOW))).toBe(canonical(mergeData(x, D([]), NOW)));
      expect(canonical(mergeData(mergeData(x, y, NOW), z, NOW))).toBe(canonical(mergeData(x, mergeData(y, z, NOW), NOW)));
      const once = mergeData(x, y, NOW);
      expect(canonical(mergeData(once, y, NOW))).toBe(canonical(once)); // re-merging known data changes nothing
    }
  });

  it('a purge beats older copies but not a later edit', () => {
    const m1 = mergeData(D([e('Gone', 10)]), D([], [{ id: 'id-Gone', at: 15 }]), NOW);
    expect(m1.entries).toHaveLength(0);
    const m2 = mergeData(D([e('Back', 30)]), D([], [{ id: 'id-Back', at: 15 }]), NOW);
    expect(m2.entries).toHaveLength(1); // edited after the deletion: kept
  });

  it('breaks exact timestamp ties the same way on both sides', () => {
    const a = D([e('X', 10, { label: 'aaa' })]);
    const b = D([e('X', 10, { label: 'bbb' })]);
    expect(canonical(mergeData(a, b, NOW))).toBe(canonical(mergeData(b, a, NOW)));
  });

  it('never moves an HOTP counter backwards', () => {
    const a = D([e('H', 20, { type: 'hotp', counter: 3 })]);
    const b = D([e('H', 10, { type: 'hotp', counter: 9 })]); // older edit, but a higher (already used) counter
    expect(mergeData(a, b, NOW).entries[0]!.counter).toBe(9);
    expect(mergeData(b, a, NOW).entries[0]!.counter).toBe(9);
  });

  it('prunes old tombstones and keeps the newest per id', () => {
    const t = pruneTombstones([{ id: 'a', at: 5 }, { id: 'a', at: 9 }, { id: 'old', at: 1 }], 1 + TOMBSTONE_TTL_MS + 5);
    expect(t).toEqual([{ id: 'a', at: 9 }]);
  });

  it('join: skips accounts added independently on both devices, keeps genuinely new ones', () => {
    const remote = D([e('GitHub', 10, { id: 'r1' })]);
    const local = D([e('GitHub', 12, { id: 'l1' }), e('Cloudflare', 12, { id: 'l2' })]); // same account, different id
    const m = mergeForJoin(remote, local, NOW);
    expect(m.entries.map((x) => x.issuer).sort()).toEqual(['Cloudflare', 'GitHub']);
    expect(m.entries.find((x) => x.issuer === 'GitHub')!.id).toBe('r1');
  });
});
