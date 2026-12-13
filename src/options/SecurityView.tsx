import { useEffect, useState } from 'react';
import { Dialog, Field, ghostButton, primaryButton } from '../components/Dialog';
import { PasswordField } from '../components/PasswordField';
import { NewPasswordFields, validateNewPassword } from '../components/NewPassword';
import { useSettings } from '../state/settings';
import { useVault } from '../state/vault-store';
import { inputClass } from '../components/Dialog';
import { changePassword, describeVaultKdf, setPersistedUnlock } from '../core/vault';
import { toast } from '../state/toast';
import { MIN_CLEAR_SECONDS } from '../lib/clipboard';

export function SecurityView() {
  const settings = useSettings();
  const update = useSettings((s) => s.update);
  const lock = useVault((s) => s.lock);
  const [pwDialog, setPwDialog] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [rememberDialog, setRememberDialog] = useState(false);
  const [kdfLabel, setKdfLabel] = useState<string | null>(null);

  useEffect(() => {
    void describeVaultKdf().then(setKdfLabel);
  }, [pwDialog]);

  const setRemember = async (on: boolean) => {
    try {
      // Save the setting first: auto-lock is computed from it.
      await update({ keepUnlocked: on });
      await setPersistedUnlock(on);
      toast(on ? 'This computer will keep the vault unlocked' : 'Vault locks normally again', 'success');
    } catch {
      await update({ keepUnlocked: !on });
      toast('Unlock the vault first', 'error');
    }
  };

  const onToggleRemember = (on: boolean) => {
    if (on) setRememberDialog(true);
    else void setRemember(false);
  };

  const changeClipboard = async (seconds: number) => {
    await update({ clipboardClearSeconds: seconds });
    if (seconds <= 0 || typeof chrome === 'undefined' || !chrome.permissions) return;
    // Optional permission: lets the clear happen only if the clipboard still holds the code.
    const has = await chrome.permissions.contains({ permissions: ['clipboardRead'] });
    if (has) return;
    const granted = await chrome.permissions.request({ permissions: ['clipboardRead'] }).catch(() => false);
    toast(
      granted
        ? 'Done - the clipboard is only cleared if it still holds the code'
        : 'Without clipboard access the clipboard is cleared whatever it contains',
      granted ? 'success' : 'info',
    );
  };

  const submitPasswordChange = async () => {
    const problem = validateNewPassword(next, confirm);
    if (problem) {
      setPwError(problem);
      return;
    }
    try {
      await changePassword(current, next);
      toast('Master password changed', 'success');
      setPwDialog(false);
      setCurrent('');
      setNext('');
      setConfirm('');
      setPwError(null);
    } catch {
      setPwError('Current password is incorrect.');
    }
  };

  return (
    <section>
      <h1 className="mb-5 text-[20px] font-bold">Security</h1>
      <div className="space-y-3">
        <Card
          title="Master password"
          description={`Secrets are encrypted with AES-256-GCM.${kdfLabel ? ` Key derivation: ${kdfLabel}.` : ''}`}
        >
          <button className={ghostButton} onClick={() => setPwDialog(true)}>
            Change password
          </button>
          <button className={ghostButton} onClick={() => void lock()}>
            Lock now
          </button>
        </Card>

        <Card
          title="Auto-lock"
          description={
            settings.keepUnlocked
              ? 'Disabled while “Remember on this computer” is on.'
              : 'Lock the vault after a period of inactivity, in every open page.'
          }
        >
          <select
            className={`${inputClass} w-44`}
            value={settings.autoLockMinutes}
            disabled={settings.keepUnlocked}
            aria-label="Auto-lock"
            onChange={(e) => void update({ autoLockMinutes: Number(e.target.value) })}
          >
            <option value={0}>Never</option>
            <option value={1}>After 1 minute</option>
            <option value={5}>After 5 minutes</option>
            <option value={15}>After 15 minutes</option>
            <option value={60}>After 1 hour</option>
          </select>
        </Card>

        <Card
          title="Remember on this computer"
          description="Stores the decryption key unprotected next to the vault so you never type the master password after a restart. Anyone who can read this browser profile can then open your codes without cracking anything, and auto-lock is turned off. “Lock now” still locks. Off by default."
        >
          <Toggle checked={settings.keepUnlocked} onChange={onToggleRemember} label="Remember on this computer" />
        </Card>

        <Card title="Privacy blur" description="Blur codes until you hover over them (shoulder-surfers beware).">
          <Toggle checked={settings.privacyBlur} onChange={(v) => void update({ privacyBlur: v })} label="Privacy blur" />
        </Card>

        <Card
          title="Clear clipboard automatically"
          description={`After copying a code, clear the clipboard. Browsers delay timers to at least ${MIN_CLEAR_SECONDS} seconds. With the optional clipboard permission it only clears if the code is still there.`}
        >
          <select
            className={`${inputClass} w-44`}
            value={Math.max(settings.clipboardClearSeconds, settings.clipboardClearSeconds > 0 ? MIN_CLEAR_SECONDS : 0)}
            aria-label="Clear clipboard automatically"
            onChange={(e) => void changeClipboard(Number(e.target.value))}
          >
            <option value={0}>Never</option>
            <option value={30}>After 30 seconds</option>
            <option value={45}>After 45 seconds</option>
            <option value={60}>After 1 minute</option>
            <option value={120}>After 2 minutes</option>
          </select>
        </Card>

        <Card title="Backup reminder" description="Show a reminder when you haven’t made an encrypted backup for a while.">
          <select
            className={`${inputClass} w-44`}
            value={settings.backupReminderDays}
            aria-label="Backup reminder"
            onChange={(e) => void update({ backupReminderDays: Number(e.target.value) })}
          >
            <option value={0}>Off</option>
            <option value={7}>Every week</option>
            <option value={30}>Every month</option>
            <option value={90}>Every 3 months</option>
          </select>
        </Card>
      </div>

      <Dialog open={rememberDialog} onClose={() => setRememberDialog(false)} title="Remember on this computer?" width={420}>
        <p className="text-[13px] leading-relaxed text-ink2">
          The decryption key will be saved in this browser profile, unencrypted, next to your vault. Anyone with access to
          your user account or a copy of the profile can read every code. Auto-lock will be switched off.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button className={primaryButton} onClick={() => setRememberDialog(false)}>
            Keep it off
          </button>
          <button
            className={ghostButton}
            onClick={() => {
              setRememberDialog(false);
              void setRemember(true);
            }}
          >
            Turn on anyway
          </button>
        </div>
      </Dialog>

      <Dialog open={pwDialog} onClose={() => setPwDialog(false)} title="Change master password">
        <Field label="Current password">
          <PasswordField value={current} onChange={setCurrent} autoFocus autoComplete="current-password" ariaLabel="Current password" />
        </Field>
        <div className="mb-3">
          <span className="mb-1 block text-[12px] font-medium text-ink2">New password</span>
          <NewPasswordFields
            password={next}
            confirm={confirm}
            onPassword={setNext}
            onConfirm={setConfirm}
            onEnter={submitPasswordChange}
            placeholder="New password"
            confirmPlaceholder="Confirm new password"
          />
        </div>
        {pwError && <p className="mb-3 text-[12px] font-medium text-danger">{pwError}</p>}
        <div className="flex justify-end gap-2">
          <button className={ghostButton} onClick={() => setPwDialog(false)}>
            Cancel
          </button>
          <button className={primaryButton} onClick={submitPasswordChange}>
            Change
          </button>
        </div>
      </Dialog>
    </section>
  );
}

export function Card({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="card flex items-center justify-between gap-4 px-4 py-3.5">
      <div className="min-w-0">
        <div className="text-[13.5px] font-semibold">{title}</div>
        {description && <div className="mt-0.5 max-w-md text-[12px] leading-relaxed text-ink2">{description}</div>}
      </div>
      <div className="flex shrink-0 gap-2">{children}</div>
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
        checked ? 'bg-accent' : 'bg-ink3'
      }`}
      onClick={() => onChange(!checked)}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? 'translate-x-[22px]' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}
