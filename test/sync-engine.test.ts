import { beforeEach, describe, expect, it } from 'vitest';
import { FakeSyncArea, TestDevice, makeTestEntry as e } from './helpers/sync-fakes';
import { NoRemoteError, RemoteExistsError, VaultLockedError } from '../src/core/sync-engine';
import { SyncDecryptError } from '../src/core/sync-codec';
import { canonical, toSyncData } from '../src/core/sync-merge';

const PW = 'Violet-Harbor-Quartz-7391';
let area: FakeSyncArea;
let clock: { t: number };
const device = (name: string) => new TestDevice(area, clock, name);

/** Run sync passes round-robin until nothing changes any more. */
async function settle(...devices: TestDevice[]) {
  for (let i = 0; i < 4; i++) for (const d of devices) await d.sync();
}
const same = async (a: TestDevice, b: TestDevice) =>
  expect(canonical(toSyncData(await a.readData()))).toBe(canonical(toSyncData(await b.readData())));

beforeEach(() => {
  area = new FakeSyncArea();
  clock = { t: 1000 };
});

describe('turning sync on', () => {
  it('uploads the vault from the first device; a second device refuses to overwrite it', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    expect((await a.state()).enabled).toBe(true);
    expect((await a.engine.inspectRemote()).exists).toBe(true);

    const b = await device('B').createVault('another-password-123');
    await expect(b.engine.enable()).rejects.toBeInstanceOf(RemoteExistsError);
    expect((await b.state()).enabled).toBe(false);
  });

  it('requires an unlocked vault', async () => {
    const a = await device('A').createVault(PW);
    a.lockVault();
    await expect(a.engine.enable()).rejects.toBeInstanceOf(VaultLockedError);
  });

  it('a brand-new device with no vault can join with the master password', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1), e('Cloudflare', 1)]);
    await a.engine.enable();
    const b = device('B'); // no vault at all
    await b.engine.joinRemote(PW);
    expect(await b.issuers()).toEqual(['Cloudflare', 'GitHub']);
    expect((await b.state()).enabled).toBe(true);
    await settle(a, b);
    await same(a, b);
  });

  it('a wrong password does not join and leaves the local vault untouched', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    const b = await device('B').createVault('b-own-password-123', [e('Mine', 1)]);
    await expect(b.engine.joinRemote('not-the-password')).rejects.toBeInstanceOf(SyncDecryptError);
    expect(await b.issuers()).toEqual(['Mine']);
    await b.unlock('b-own-password-123'); // still opens with its own password
    expect((await b.state()).enabled).toBe(false);
  });

  it('joining an existing vault merges local entries in without duplicating shared accounts', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1, { id: 'a-gh' })]);
    await a.engine.enable();
    const b = await device('B').createVault('b-own-password-123', [e('GitHub', 2, { id: 'b-gh' }), e('OnlyOnB', 2, { id: 'b-only' })]);
    await b.engine.joinRemote(PW);
    expect(await b.issuers()).toEqual(['GitHub', 'OnlyOnB']);
    await b.unlock(PW); // B is now keyed with the shared master password
    await settle(a, b);
    expect(await a.issuers()).toEqual(['GitHub', 'OnlyOnB']);
    await same(a, b);
  });

  it('refuses to join over a local vault it cannot read (locked)', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    const b = await device('B').createVault('b-own-password-123', [e('Mine', 1)]);
    b.lockVault();
    await expect(b.engine.joinRemote(PW)).rejects.toBeInstanceOf(VaultLockedError);
    await b.unlock('b-own-password-123');
    expect(await b.issuers()).toEqual(['Mine']);
  });

  it('joining when nothing is synced says so', async () => {
    await expect(device('B').engine.joinRemote(PW)).rejects.toBeInstanceOf(NoRemoteError);
  });
});

describe('staying in sync', () => {
  let a: TestDevice;
  let b: TestDevice;
  beforeEach(async () => {
    a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    b = device('B');
    await b.engine.joinRemote(PW);
  });

  it('propagates edits in both directions', async () => {
    clock.t += 10;
    await a.edit((es) => [...es, e('AddedOnA', clock.t)]);
    await settle(a, b);
    expect(await b.issuers()).toEqual(['AddedOnA', 'GitHub']);

    clock.t += 10;
    await b.edit((es) => [...es, e('AddedOnB', clock.t)]);
    await settle(a, b);
    expect(await a.issuers()).toEqual(['AddedOnA', 'AddedOnB', 'GitHub']);
    await same(a, b);
  });

  it('merges edits made on both devices before either synced', async () => {
    clock.t += 10;
    await a.edit((es) => [...es, e('FromA', clock.t)]);
    clock.t += 1;
    await b.edit((es) => [...es, e('FromB', clock.t)]);
    await settle(a, b);
    expect(await a.issuers()).toEqual(['FromA', 'FromB', 'GitHub']);
    await same(a, b);
  });

  it('last edit wins when the same entry changes on both devices', async () => {
    clock.t += 10;
    await a.edit((es) => es.map((x) => ({ ...x, label: 'edited-on-A', updatedAt: clock.t })));
    clock.t += 5;
    await b.edit((es) => es.map((x) => ({ ...x, label: 'edited-on-B', updatedAt: clock.t })));
    await settle(a, b);
    expect((await a.entries())[0]!.label).toBe('edited-on-B');
    expect((await b.entries())[0]!.label).toBe('edited-on-B');
  });

  it('a permanent delete propagates and is not resurrected by the other device', async () => {
    await settle(a, b);
    clock.t += 10;
    await a.edit((es) => es.filter((x) => x.issuer !== 'GitHub')); // purge on A
    await settle(a, b);
    expect(await b.issuers()).toEqual([]);
    clock.t += 10;
    await b.edit((es) => [...es, e('NewOnB', clock.t)]); // B keeps working; GitHub must stay gone
    await settle(a, b);
    expect(await a.issuers()).toEqual(['NewOnB']);
    expect(await b.issuers()).toEqual(['NewOnB']);
  });

  it('moving to trash (soft delete) syncs as a normal edit and can be restored', async () => {
    clock.t += 10;
    await a.edit((es) => es.map((x) => ({ ...x, deletedAt: clock.t, updatedAt: clock.t })));
    await settle(a, b);
    expect((await b.entries())[0]!.deletedAt).not.toBeNull();
    clock.t += 10;
    await b.edit((es) => es.map((x) => ({ ...x, deletedAt: null, updatedAt: clock.t })));
    await settle(a, b);
    expect((await a.entries())[0]!.deletedAt).toBeNull();
  });

  it('does not ping-pong: once converged, further passes write nothing to browser sync', async () => {
    clock.t += 10;
    await a.edit((es) => [...es, e('X', clock.t)]);
    await settle(a, b);
    const writesBefore = area.writes;
    for (let i = 0; i < 5; i++) {
      await a.sync();
      await b.sync();
    }
    expect(area.writes).toBe(writesBefore);
  });

  it('a locked device catches up after it is unlocked', async () => {
    b.lockVault();
    clock.t += 10;
    await a.edit((es) => [...es, e('WhileLocked', clock.t)]);
    await a.sync();
    await b.sync();
    expect((await b.state()).status).toBe('locked');
    expect((await b.state()).pending).toBe(true);

    await b.unlock(PW);
    await b.sync();
    expect((await b.state()).status).toBe('idle');
    expect(await b.issuers()).toEqual(['GitHub', 'WhileLocked']);
  });

  it('shows both devices (names are encrypted in sync storage)', async () => {
    await settle(a, b);
    const names = (await a.engine.listDevices()).map((d) => d.name).sort();
    expect(names).toEqual(['A', 'B']);
    expect((await a.engine.listDevices()).find((d) => d.self)!.name).toBe('A');
    expect(JSON.stringify(area.data)).not.toMatch(/"name"/);
    expect(JSON.stringify(area.data)).not.toContain('GitHub');
  });
});

describe('master password changes', () => {
  it('the other device asks for the new password, then converges (its own edits are kept)', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    const b = device('B');
    await b.engine.joinRemote(PW);

    clock.t += 5;
    await b.edit((es) => [...es, e('EditedOnBWhileAChangedPw', clock.t)]); // not yet synced
    await a.changePassword('A-new-Password-4455');
    await a.sync(); // A publishes the re-keyed snapshot
    expect((await a.state()).status).toBe('idle');

    await b.sync();
    const st = await b.state();
    expect(st.status).toBe('needs-password');
    expect(st.errorCode).toBe('rekeyed');

    await expect(b.engine.joinRemote(PW)).rejects.toBeInstanceOf(SyncDecryptError); // old password no longer works
    await b.engine.joinRemote('A-new-Password-4455');
    await settle(a, b);
    expect(await a.issuers()).toEqual(['EditedOnBWhileAChangedPw', 'GitHub']);
    await same(a, b);
    expect((await b.state()).status).toBe('idle');
  });

  it('if both devices changed the password, neither overwrites the other', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    const b = device('B');
    await b.engine.joinRemote(PW);
    await a.changePassword('A-only-Password-1111');
    await b.changePassword('B-only-Password-2222');
    await a.sync();
    await b.sync();
    expect((await b.state()).status).toBe('needs-password');
  });
});

describe('failure modes', () => {
  it('reports a deleted synced copy and recovers by re-uploading', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    area.data = {}; // wiped (e.g. cleared elsewhere)
    await a.sync();
    expect((await a.state()).errorCode).toBe('remote-missing');
    await a.engine.replaceRemoteWithLocal();
    expect((await a.state()).status).toBe('idle');
    expect((await a.engine.inspectRemote()).exists).toBe(true);
  });

  it('a replaced vault (someone re-uploaded) makes other devices ask for the password', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    const b = device('B');
    await b.engine.joinRemote(PW);
    await a.engine.replaceRemoteWithLocal(); // new sync identity
    await b.sync();
    expect((await b.state()).errorCode).toBe('replaced');
    await b.engine.joinRemote(PW);
    expect((await b.state()).status).toBe('idle');
  });

  it('a vault too big for browser sync reports a clear error and leaves local + remote data intact', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    const noise = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(2900)))); // incompressible
    clock.t += 5;
    await a.edit((es) => [...es, ...Array.from({ length: 60 }, (_, i) => e(`Big${i}`, clock.t, { note: noise() }))]);
    await a.sync();
    const st = await a.state();
    expect(st.status).toBe('error');
    expect(st.errorCode).toBe('quota');
    expect(st.error).toMatch(/too large/i);
    expect((await a.issuers()).length).toBe(61); // nothing lost locally
    expect((await a.engine.inspectRemote()).exists).toBe(true); // old snapshot still valid
    // shrinking the vault recovers
    await a.edit((es) => es.filter((x) => !x.issuer.startsWith('Big')));
    clock.t += 5;
    await a.sync();
    expect((await a.state()).status).toBe('idle');
  });

  it('a browser-sync WRITE RATE limit is reported as temporary (not as "too large") and recovers', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    clock.t += 5;
    await a.edit((es) => [...es, e('Burst', clock.t)]);
    area.failNextSet = 'This request exceeds the MAX_WRITE_OPERATIONS_PER_MINUTE quota.';
    await a.sync();
    const st = await a.state();
    expect(st.status).toBe('error');
    expect(st.errorCode).toBe('ratelimit');
    expect(st.error).not.toMatch(/too large/i);
    await a.sync(); // retry succeeds
    expect((await a.state()).status).toBe('idle');
    const b = device('B');
    await b.engine.joinRemote(PW);
    expect(await b.issuers()).toEqual(['Burst', 'GitHub']);
  });

  it('turning sync off keeps the synced copy for other devices; "delete" removes it', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    const b = device('B');
    await b.engine.joinRemote(PW);
    await b.engine.disable(false);
    expect((await b.state()).enabled).toBe(false);
    expect((await a.engine.inspectRemote()).exists).toBe(true);
    await b.sync(); // does nothing while off
    expect((await b.state()).status).toBe('off');

    await a.engine.disable(true);
    expect((await a.engine.inspectRemote()).exists).toBe(false);
    expect(Object.keys(area.data)).toEqual([]);
  });

  it('survives corrupt data in sync storage without damaging the local vault', async () => {
    const a = await device('A').createVault(PW, [e('GitHub', 1)]);
    await a.engine.enable();
    const meta = area.data['2th.meta'] as Record<string, unknown>;
    const chunkKey = Object.keys(area.data).find((k) => k.includes('.c.'))!;
    area.data[chunkKey] = 'A'.repeat(String(area.data[chunkKey]).length); // right length, garbage content
    area.data['2th.meta'] = { ...meta, gen: meta.gen };
    clock.t += 5;
    await a.edit((es) => [...es, e('Local', clock.t)]);
    await a.sync();
    expect((await a.state()).status).toBe('error');
    expect(await a.issuers()).toEqual(['GitHub', 'Local']);
  });
});
