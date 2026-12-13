import { useSyncState } from '../hooks/useSyncState';
import { openManager } from '../lib/nav';
import { primaryButton } from './Dialog';
import { cx } from './cx';

/** Popup banner shown only when sync needs the user (password changed elsewhere, or a persistent error). */
export function SyncNotice({ className }: { className?: string }) {
  const { state } = useSyncState();
  if (!state?.enabled) return null;
  if (state.status !== 'needs-password' && !(state.status === 'error' && state.errorCode !== 'other' && state.errorCode !== 'ratelimit')) return null;
  return (
    <div className={cx('card border-danger/40 p-3', className)} role="status">
      <p className="text-[13px] font-semibold">{state.status === 'needs-password' ? 'Sync needs your password' : 'Sync problem'}</p>
      <p className="mt-0.5 text-[12px] leading-relaxed text-ink2">{state.error}</p>
      <button className={cx(primaryButton, 'mt-2 px-3 py-1.5 text-[12px]')} onClick={() => openManager('sync')}>
        Open sync settings
      </button>
    </div>
  );
}
