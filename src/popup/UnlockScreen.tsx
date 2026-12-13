import { useState } from 'react';
import { Logo } from '../components/Logo';
import { PasswordField } from '../components/PasswordField';
import { Dialog, ghostButton, inputClass, primaryButton } from '../components/Dialog';
import { useVault } from '../state/vault-store';
import { resetVault } from '../core/vault';
import { cx } from '../components/cx';

export function UnlockScreen() {
  const unlock = useVault((s) => s.unlock);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [typed, setTyped] = useState('');

  const submit = async () => {
    setBusy(true);
    setError(false);
    try {
      await unlock(password);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const doReset = async () => {
    await resetVault();
    location.reload();
  };

  return (
    <div className={cx('flex flex-1 flex-col justify-center px-7', error && 'anim-shake')}>
      <Logo size={40} />
      <h1 className="mt-5 text-[19px] font-bold">Vault locked</h1>
      <p className="mt-1 text-[13px] text-ink2">Enter your master password to decrypt your codes.</p>
      <div className="mt-5 space-y-3">
        <PasswordField
          value={password}
          onChange={setPassword}
          placeholder="Master password"
          autoFocus
          onEnter={submit}
          autoComplete="current-password"
        />
        {error && <p className="text-[12px] font-medium text-danger">Wrong password.</p>}
        <button className={`${primaryButton} w-full`} onClick={submit} disabled={busy || !password}>
          {busy ? 'Decrypting…' : 'Unlock'}
        </button>
        <button className="w-full text-[12px] text-ink3 hover:text-danger" onClick={() => setResetOpen(true)}>
          Forgot password?
        </button>
      </div>

      <Dialog open={resetOpen} onClose={() => setResetOpen(false)} title="Reset vault?">
        <p className="text-[13px] leading-relaxed text-ink2">
          Without the master password the encrypted data cannot be recovered. Resetting deletes every
          stored code on this device. If you have an encrypted backup you can restore it afterwards.
        </p>
        <label className="mt-3 block text-[12px] font-medium text-ink2">
          Type DELETE to confirm
          <input className={`${inputClass} mt-1`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <button className={ghostButton} onClick={() => setResetOpen(false)}>
            Keep vault
          </button>
          <button className={primaryButton} onClick={doReset} disabled={typed.trim() !== 'DELETE'}>
            Delete everything
          </button>
        </div>
      </Dialog>
    </div>
  );
}
