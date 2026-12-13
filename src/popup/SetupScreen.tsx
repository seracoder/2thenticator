import { useEffect, useState } from 'react';
import { Logo } from '../components/Logo';
import { NewPasswordFields, validateNewPassword } from '../components/NewPassword';
import { primaryButton } from '../components/Dialog';
import { useVault } from '../state/vault-store';
import { PasswordField } from '../components/PasswordField';
import { ensureDeviceName, getSyncEngine } from '../core/sync';
import { SyncDecryptError, type SyncMeta } from '../core/sync-codec';
import { timeAgo } from '../lib/time';

export function SetupScreen() {
  const setup = useVault((s) => s.setup);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const problem = validateNewPassword(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await setup(password);
    } catch {
      setError('Could not create the vault.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-y-auto px-7 py-4">
      {/* my-auto centres short content but, unlike justify-center, never makes the top unreachable when it overflows */}
      <div className="my-auto">
      <Logo size={40} />
      <h1 className="mt-4 text-[19px] font-bold">Create your vault</h1>
      <p className="mt-1.5 text-[13px] leading-relaxed text-ink2">
        Your codes are encrypted (AES-256-GCM, key from your master password via Argon2id) and stored only on this
        device. No account and no network by default; syncing across your devices is optional.
      </p>
      <div className="mt-4 space-y-3">
        <NewPasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} autoFocus onEnter={submit} />
        {error && <p className="text-[12px] font-medium text-danger">{error}</p>}
        <button className={`${primaryButton} w-full`} onClick={submit} disabled={busy || !password || !confirm}>
          {busy ? 'Creating…' : 'Create vault'}
        </button>
      </div>
      <RestoreFromSync />
      <p className="mt-4 text-[12px] leading-relaxed text-ink3">
        There is no password recovery: if you forget the master password, the vault cannot be decrypted.
        Export encrypted backups regularly.
      </p>
      </div>
    </div>
  );
}

/** New device: if browser sync already holds a vault, offer to restore it instead of starting empty. */
function RestoreFromSync() {
  const [meta, setMeta] = useState<SyncMeta | null>(null);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const engine = getSyncEngine();
    if (!engine) return;
    void engine.inspectRemote().then((r) => setMeta(r.meta ?? null)).catch(() => undefined);
  }, []);

  if (!meta) return null;

  const restore = async () => {
    const engine = getSyncEngine();
    if (!engine) return;
    setBusy(true);
    setErr(null);
    try {
      await ensureDeviceName(engine);
      await engine.joinRemote(pw);
      await useVault.getState().init(); // the vault now exists and is unlocked
    } catch (e) {
      setErr(e instanceof SyncDecryptError ? 'Wrong master password for the synced vault.' : 'Could not restore the synced vault.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-5 rounded-xl border border-accent/50 bg-accent-soft p-3.5">
      <p className="text-[13px] font-semibold">Use your synced vault instead</p>
      <p className="mt-0.5 text-[12px] leading-relaxed text-ink2">
        Your browser sync holds a 2thenticator vault (updated {timeAgo(meta.updatedAt)}). Enter its master password to restore it
        here and keep syncing.
      </p>
      <div className="mt-2.5 space-y-2">
        <PasswordField value={pw} onChange={setPw} onEnter={restore} autoComplete="current-password" placeholder="Synced vault master password" ariaLabel="Synced vault master password" />
        {err && <p className="text-[12px] font-medium text-danger">{err}</p>}
        <button className={`${primaryButton} w-full`} onClick={restore} disabled={busy || !pw}>
          {busy ? 'Restoring…' : 'Restore synced vault'}
        </button>
      </div>
    </div>
  );
}
