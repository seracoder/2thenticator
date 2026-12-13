import { useCallback, useEffect, useState } from 'react';
import { Dialog, Field, dangerButton, ghostButton, primaryButton } from '../components/Dialog';
import { PasswordField } from '../components/PasswordField';
import { cx } from '../components/cx';
import { useSyncState } from '../hooks/useSyncState';
import { ensureDeviceName, getSyncEngine } from '../core/sync';
import { RemoteExistsError, VaultLockedError, type DeviceInfo } from '../core/sync-engine';
import { SyncDecryptError, type SyncMeta } from '../core/sync-codec';
import { estimateStrength } from '../core/strength';
import { verifyMasterPassword } from '../core/vault';
import { SYNC_QUOTA_BYTES, type SyncUsage } from '../platform/sync-transport';
import { timeAgo } from '../lib/time';
import { toast } from '../state/toast';
import { inputClass } from '../components/Dialog';

const STATUS_LABEL = {
  off: 'Off',
  idle: 'Up to date',
  syncing: 'Syncing…',
  locked: 'Waiting for unlock',
  'needs-password': 'Needs your attention',
  error: 'Problem',
} as const;

export function SyncView() {
  const engine = getSyncEngine();
  const { state, loaded } = useSyncState();

  if (!engine) {
    return (
      <section>
        <h1 className="mb-5 text-[20px] font-bold">Sync</h1>
        <div className="card p-5 text-[13px] text-ink2">
          Browser sync isn’t available here (this page isn’t running as a browser extension).
        </div>
      </section>
    );
  }
  if (!loaded) return null;
  return (
    <section>
      <h1 className="mb-1 text-[20px] font-bold">Sync</h1>
      <p className="mb-5 max-w-xl text-[13px] leading-relaxed text-ink2">
        Optional. Keeps your codes in step across your own browsers using your browser’s built-in sync - no 2thenticator
        server, no extra account. Everything is encrypted with your master password before it leaves this device.
      </p>
      {state?.enabled ? <Enabled /> : <Disabled />}
    </section>
  );
}

// ---------------------------------------------------------------------------- not enabled

function Disabled() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="card mb-3 p-5">
        <h2 className="text-[15px] font-semibold">How it works</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-ink2">
          <li>
            An encrypted copy of your vault is stored in your browser’s sync storage. Google, Microsoft or Brave only ever see
            ciphertext, never your codes.
          </li>
          <li>
            All your devices use the <b>same master password</b>. A new device joins by typing it. Change it on one device and
            the others will ask for the new one.
          </li>
          <li>Roughly 100 KB is available - a few hundred accounts. This page shows how much you’re using.</li>
          <li>Entries, groups, notes and the trash sync. Settings do not.</li>
        </ul>
      </div>
      <div className="card mb-4 border-accent/40 p-5">
        <h2 className="text-[15px] font-semibold">Does your browser sync extension data?</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink2">
          This uses your browser’s own extension sync, so it only reaches your other devices if that is switched on. It is
          well established in Chrome and expected in Edge. In Brave, Vivaldi and Opera it depends on their sync service
          carrying extension data, which can’t be guaranteed: after you turn it on, this page shows whether your other devices
          check in. In your browser’s sync settings make sure <b>Extensions</b> (extension settings) is included.
        </p>
      </div>
      <button className={primaryButton} onClick={() => setOpen(true)}>
        Turn on sync…
      </button>
      <EnableDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function EnableDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const engine = getSyncEngine()!;
  const [pw, setPw] = useState('');
  const [step, setStep] = useState<'password' | 'found'>('password');
  const [weakAck, setWeakAck] = useState(false);
  const [showWeak, setShowWeak] = useState(false);
  const [found, setFound] = useState<SyncMeta | null>(null);
  const [joinPw, setJoinPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const reset = () => {
    setPw('');
    setStep('password');
    setWeakAck(false);
    setShowWeak(false);
    setFound(null);
    setJoinPw('');
    setErr(null);
  };
  const close = () => {
    reset();
    onClose();
  };

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (!(await verifyMasterPassword(pw))) {
        setErr('That is not your master password.');
        return;
      }
      // The synced ciphertext lives in a cloud account, so guessing it offline is a real risk: nudge towards a strong password.
      if (estimateStrength(pw).score < 3 && !weakAck) {
        setShowWeak(true);
        return;
      }
      await ensureDeviceName(engine);
      await engine.enable();
      toast('Sync is on', 'success');
      close();
    } catch (e) {
      if (e instanceof RemoteExistsError) {
        setFound(e.meta);
        setStep('found');
      } else if (e instanceof VaultLockedError) setErr('Unlock the vault first.');
      else setErr(e instanceof Error ? e.message : 'Could not turn on sync.');
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    setBusy(true);
    setErr(null);
    try {
      await ensureDeviceName(engine);
      await engine.joinRemote(joinPw);
      toast('Joined the synced vault', 'success');
      close();
    } catch (e) {
      setErr(e instanceof SyncDecryptError ? 'That is not the synced vault’s master password.' : e instanceof Error ? e.message : 'Could not join.');
    } finally {
      setBusy(false);
    }
  };

  const replace = async () => {
    if (!confirm('Replace the synced vault with THIS device’s vault? Your other devices will have to rejoin, and anything only they have will be merged back in when they do.')) return;
    setBusy(true);
    try {
      await ensureDeviceName(engine);
      await engine.replaceRemoteWithLocal();
      toast('Synced vault replaced', 'success');
      close();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not replace.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} title={step === 'password' ? 'Turn on sync' : 'A synced vault already exists'} width={440}>
      {step === 'password' ? (
        <>
          <p className="mb-3 text-[12px] leading-relaxed text-ink2">
            Confirm your master password. It protects the synced copy - anyone who gets into your cloud account could try to
            guess it offline, so it should be strong.
          </p>
          <Field label="Master password">
            <PasswordField value={pw} onChange={(v) => { setPw(v); setShowWeak(false); }} autoFocus onEnter={submit} autoComplete="current-password" ariaLabel="Master password" />
          </Field>
          {showWeak && (
            <label className="mb-3 flex items-start gap-2 rounded-lg border border-line bg-surface2 p-2.5 text-[12px] leading-relaxed text-ink2">
              <input type="checkbox" className="mt-0.5" checked={weakAck} onChange={(e) => setWeakAck(e.target.checked)} />
              <span>
                Your master password is only <b>{estimateStrength(pw).label.toLowerCase()}</b>. Change it first (Security →
                Change password), or tick this to continue anyway.
              </span>
            </label>
          )}
          {err && <p className="mb-2 text-[12px] font-medium text-danger">{err}</p>}
          <div className="flex justify-end gap-2">
            <button className={ghostButton} onClick={close}>Cancel</button>
            <button className={primaryButton} disabled={!pw || busy || (showWeak && !weakAck)} onClick={submit}>
              {busy ? 'Working…' : showWeak ? 'Turn on anyway' : 'Turn on'}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="mb-3 text-[13px] leading-relaxed text-ink2">
            Synced data from another device was found{found ? ` (updated ${timeAgo(found.updatedAt)})` : ''}. Join it to merge your
            entries into it. Duplicates are skipped, and <b>this device’s master password becomes the synced vault’s password</b>.
          </p>
          <Field label="Master password of the synced vault">
            <PasswordField value={joinPw} onChange={setJoinPw} autoFocus onEnter={join} autoComplete="current-password" ariaLabel="Synced vault master password" />
          </Field>
          {err && <p className="mb-2 text-[12px] font-medium text-danger">{err}</p>}
          <div className="flex flex-wrap justify-between gap-2">
            <button className={dangerButton} disabled={busy} onClick={replace}>
              Replace it with this device…
            </button>
            <div className="flex gap-2">
              <button className={ghostButton} onClick={close}>Cancel</button>
              <button className={primaryButton} disabled={!joinPw || busy} onClick={join}>
                {busy ? 'Joining…' : 'Join'}
              </button>
            </div>
          </div>
        </>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------- enabled

function Enabled() {
  const engine = getSyncEngine()!;
  const { state } = useSyncState();
  const [usage, setUsage] = useState<SyncUsage | null>(null);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [name, setName] = useState(state?.deviceName ?? '');
  const [busy, setBusy] = useState(false);
  const [offOpen, setOffOpen] = useState(false);
  const [now, setNow] = useState(Date.now());

  const refresh = useCallback(async () => {
    try {
      setUsage(await engine.usage());
      setDevices(await engine.listDevices());
    } catch {
      /* shown via sync status */
    }
    setNow(Date.now());
  }, [engine]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [refresh, state?.lastSyncAt]);

  // The state arrives after first render: fill the name box once it is known (and when it changes).
  useEffect(() => {
    if (state?.deviceName) setName(state.deviceName);
  }, [state?.deviceName]);

  if (!state) return null;
  const others = devices.filter((d) => !d.self);
  const waitingForOthers = others.length === 0 && state.enabledAt && now - state.enabledAt > 10 * 60_000;
  const pct = usage ? Math.min(100, Math.round((usage.used / SYNC_QUOTA_BYTES) * 100)) : 0;

  const syncNow = async () => {
    setBusy(true);
    try {
      await engine.request();
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async (deleteRemote: boolean) => {
    await engine.disable(deleteRemote);
    setOffOpen(false);
    toast(deleteRemote ? 'Sync turned off and the synced copy deleted' : 'Sync turned off on this device', 'success');
  };

  return (
    <div className="space-y-3">
      <div className="card p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={cx(
                  'inline-block h-2.5 w-2.5 rounded-full',
                  state.status === 'idle' ? 'bg-[#2f9e6b]' : state.status === 'syncing' ? 'bg-accent' : state.status === 'locked' ? 'bg-ink3' : 'bg-danger',
                )}
                aria-hidden="true"
              />
              <h2 className="text-[15px] font-semibold">{STATUS_LABEL[state.status]}</h2>
            </div>
            <p className="mt-1 text-[12px] text-ink2">
              {state.lastSyncAt ? `Last synced ${timeAgo(state.lastSyncAt, now)}` : 'Not synced yet'}
              {state.status === 'locked' ? ' · unlock the vault to sync' : ''}
            </p>
          </div>
          <button className={ghostButton} onClick={syncNow} disabled={busy || state.status === 'locked'}>
            {busy ? 'Syncing…' : 'Sync now'}
          </button>
        </div>
        {state.status === 'error' && <ErrorPanel code={state.errorCode} message={state.error} onFixed={refresh} />}
        {state.status === 'needs-password' && <RejoinPanel message={state.error} />}
      </div>

      <div className="card p-5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[15px] font-semibold">Browser sync storage</h2>
          <span className="text-[12px] text-ink2">
            {usage ? `${Math.max(1, Math.round(usage.used / 1024))} KB of ${Math.round(SYNC_QUOTA_BYTES / 1024)} KB` : '…'}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Sync storage used">
          <div className={cx('h-full rounded-full', pct > 85 ? 'bg-danger' : 'bg-accent')} style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1.5 text-[12px] text-ink3">Notes and uploaded icons take the most room.</p>
      </div>

      <div className="card p-5">
        <h2 className="text-[15px] font-semibold">Devices</h2>
        <ul className="mt-2 divide-y divide-line">
          {devices.length === 0 && <li className="py-2 text-[13px] text-ink2">Nothing checked in yet.</li>}
          {devices.map((d) => (
            <li key={d.id} className="flex items-center justify-between py-2 text-[13px]">
              <span>
                {d.name} {d.self && <span className="text-ink3">(this device)</span>}
              </span>
              <span className="text-[12px] text-ink2">seen {timeAgo(d.lastSeen, now)}</span>
            </li>
          ))}
        </ul>
        {waitingForOthers && (
          <p className="mt-2 rounded-lg border border-line bg-surface2 p-2.5 text-[12px] leading-relaxed text-ink2" role="status">
            No other device has checked in yet. Make sure 2thenticator is installed and synced on another browser, and that
            your browser’s sync includes <b>Extensions</b>. If your other devices run a browser whose sync doesn’t carry
            extension data, they will never appear here - use an encrypted backup to move your codes instead.
          </p>
        )}
        <div className="mt-3 flex items-end gap-2">
          <label className="flex-1 text-[12px] font-medium text-ink2">
            This device’s name (stored encrypted)
            <input className={cx(inputClass, 'mt-1')} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className={ghostButton} disabled={name.trim() === state.deviceName} onClick={() => void engine.setDeviceName(name).then(refresh)}>
            Save name
          </button>
        </div>
      </div>

      <div className="card flex items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-[15px] font-semibold">Turn off sync</h2>
          <p className="mt-0.5 max-w-md text-[12px] text-ink2">Your entries stay on this device either way.</p>
        </div>
        <button className={dangerButton} onClick={() => setOffOpen(true)}>
          Turn off…
        </button>
      </div>

      <Dialog open={offOpen} onClose={() => setOffOpen(false)} title="Turn off sync" width={420}>
        <p className="text-[13px] leading-relaxed text-ink2">
          <b>Turn off on this device</b> leaves the synced copy for your other devices.
          <br />
          <b>Turn off and delete the synced copy</b> removes it from browser sync for every device; they will report a problem and
          can upload their own vault again.
        </p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button className={ghostButton} onClick={() => setOffOpen(false)}>Cancel</button>
          <button className={ghostButton} onClick={() => void turnOff(false)}>Turn off here</button>
          <button className={dangerButton} onClick={() => void turnOff(true)}>Turn off and delete copy</button>
        </div>
      </Dialog>
    </div>
  );
}

function RejoinPanel({ message }: { message?: string }) {
  const engine = getSyncEngine()!;
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await engine.joinRemote(pw);
      toast('Sync resumed', 'success');
      setPw('');
    } catch (e) {
      setErr(e instanceof SyncDecryptError ? 'That is not the synced vault’s current master password.' : e instanceof Error ? e.message : 'Could not rejoin.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-3 rounded-xl border border-accent/50 bg-accent-soft p-3">
      <p className="text-[13px] leading-relaxed">{message}</p>
      <p className="mt-1 text-[12px] text-ink2">Your entries on this device are merged in, nothing is lost.</p>
      <div className="mt-2 max-w-sm">
        <PasswordField value={pw} onChange={setPw} onEnter={go} autoComplete="current-password" placeholder="Synced vault master password" ariaLabel="Synced vault master password" />
      </div>
      {err && <p className="mt-1.5 text-[12px] font-medium text-danger">{err}</p>}
      <button className={cx(primaryButton, 'mt-2')} disabled={!pw || busy} onClick={go}>
        {busy ? 'Rejoining…' : 'Rejoin'}
      </button>
    </div>
  );
}

function ErrorPanel({ code, message, onFixed }: { code?: string; message?: string; onFixed: () => void }) {
  const engine = getSyncEngine()!;
  const [busy, setBusy] = useState(false);
  const reupload = async () => {
    if (!confirm('Upload this device’s vault to browser sync again? Other devices will rejoin with the master password.')) return;
    setBusy(true);
    try {
      await engine.replaceRemoteWithLocal();
      toast('Uploaded to browser sync', 'success');
      onFixed();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Upload failed', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-3 rounded-xl border border-danger/40 bg-danger/10 p-3 text-[13px] leading-relaxed" role="alert">
      <p>{message ?? 'Something went wrong.'}</p>
      {code === 'quota' && (
        <p className="mt-1 text-[12px] text-ink2">
          Remove large notes or uploaded icons, or empty the trash, and sync will resume. Nothing was lost on this device.
        </p>
      )}
      {code === 'remote-missing' && (
        <button className={cx(primaryButton, 'mt-2')} disabled={busy} onClick={reupload}>
          Upload this device’s vault again
        </button>
      )}
      {code === 'ratelimit' && (
        <p className="mt-1 text-[12px] text-ink2">This is temporary - it retries automatically. Your changes are safe on this device.</p>
      )}
      {(code === 'other' || code === 'decrypt') && (
        <p className="mt-1 text-[12px] text-ink2">It will retry automatically; you can also press Sync now.</p>
      )}
    </div>
  );
}
