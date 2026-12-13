import { useSettings } from '../state/settings';
import { useVault } from '../state/vault-store';
import { backupDue } from '../core/backup-reminder';
import { openManager } from '../lib/nav';
import { ghostButton, primaryButton } from './Dialog';
import { cx } from './cx';

/** "You have no recent backup" nudge. Hidden when backups are current, switched off or snoozed. */
export function BackupBanner({ className }: { className?: string }) {
  const settings = useSettings();
  const update = useSettings((s) => s.update);
  const entries = useVault((s) => s.entries);
  if (!settings.loaded || !backupDue(settings, entries)) return null;
  const never = settings.lastBackupAt === 0;
  return (
    <div className={cx('card border-accent/40 p-3', className)} role="status">
      <p className="text-[13px] font-semibold">{never ? 'No backup yet' : 'Your backup is out of date'}</p>
      <p className="mt-0.5 text-[12px] leading-relaxed text-ink2">
        Codes live only in this browser. If the profile is lost or reset, you lose access to your accounts.
      </p>
      <div className="mt-2 flex gap-2">
        <button className={cx(primaryButton, 'px-3 py-1.5 text-[12px]')} onClick={() => openManager('data')}>
          Back up now
        </button>
        <button
          className={cx(ghostButton, 'px-3 py-1.5 text-[12px]')}
          onClick={() => void update({ backupSnoozedUntil: Date.now() + 7 * 86_400_000 })}
        >
          Remind me in a week
        </button>
      </div>
    </div>
  );
}
