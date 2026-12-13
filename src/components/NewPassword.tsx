import { useState } from 'react';
import { PasswordField } from './PasswordField';
import { ghostButton } from './Dialog';
import { cx } from './cx';
import { estimateStrength, generatePassphrase, passwordProblem } from '../core/strength';
import { toast } from '../state/toast';

const BAR = ['bg-danger', 'bg-danger', 'bg-[#c98400]', 'bg-[#2f9e6b]', 'bg-[#2f9e6b]'];

export function StrengthMeter({ password }: { password: string }) {
  if (!password) return null;
  const s = estimateStrength(password);
  return (
    <div className="mt-1.5" aria-live="polite">
      <div className="flex gap-1" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={cx('h-1 flex-1 rounded-full', i <= s.score - 1 ? BAR[s.score] : 'bg-line')} />
        ))}
      </div>
      <p className="mt-1 text-[12px] text-ink2">
        Strength: <b>{s.label}</b>
      </p>
    </div>
  );
}

/** Returns an error message, or null when `password` + `confirm` are acceptable for a vault/backup. */
export function validateNewPassword(password: string, confirm: string): string | null {
  const problem = passwordProblem(password);
  if (problem) return problem;
  if (password !== confirm) return 'Passwords do not match.';
  return null;
}

/**
 * Password + confirmation with a strength meter and an optional random-passphrase generator.
 * The generator shows the phrase in the open so the person can write it down.
 */
export function NewPasswordFields({
  password,
  confirm,
  onPassword,
  onConfirm,
  onEnter,
  autoFocus,
  placeholder = 'Master password',
  confirmPlaceholder = 'Confirm password',
}: {
  password: string;
  confirm: string;
  onPassword: (v: string) => void;
  onConfirm: (v: string) => void;
  onEnter?: () => void;
  autoFocus?: boolean;
  placeholder?: string;
  confirmPlaceholder?: string;
}) {
  const [generated, setGenerated] = useState<string | null>(null);

  const generate = () => {
    const phrase = generatePassphrase(6);
    setGenerated(phrase);
    onPassword(phrase);
    onConfirm(phrase);
  };

  return (
    <div className="space-y-2">
      <div>
        <PasswordField value={password} onChange={onPassword} placeholder={placeholder} autoFocus={autoFocus} onEnter={onEnter} />
        <StrengthMeter password={password} />
      </div>
      <PasswordField value={confirm} onChange={onConfirm} placeholder={confirmPlaceholder} onEnter={onEnter} ariaLabel={confirmPlaceholder} />
      {password && confirm && password !== confirm && <p className="text-[12px] font-medium text-danger">Passwords do not match.</p>}
      <button type="button" className="text-[12px] font-medium text-accent-text hover:underline" onClick={generate}>
        Generate a random 6-word passphrase
      </button>
      {generated && (
        <div className="rounded-lg border border-line bg-surface2 p-2.5">
          <p className="font-mono text-[13px] font-semibold break-words">{generated}</p>
          <p className="mt-1 text-[12px] text-ink2">Filled in above. Write it down now - it can&apos;t be recovered.</p>
          <button
            type="button"
            className={cx(ghostButton, 'mt-1.5 px-2 py-1 text-[12px]')}
            onClick={() => void navigator.clipboard.writeText(generated).then(() => toast('Passphrase copied', 'success'))}
          >
            Copy
          </button>
        </div>
      )}
    </div>
  );
}
