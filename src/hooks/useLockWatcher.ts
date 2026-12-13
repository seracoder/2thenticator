import { useEffect } from 'react';
import { useVault } from '../state/vault-store';
import { touchActivity } from '../core/vault';

/**
 * Keeps an extension page honest about the lock state: re-checks the session when the page
 * becomes visible and every few seconds, and slides the auto-lock window on user activity.
 */
export function useLockWatcher(): void {
  const checkLock = useVault((s) => s.checkLock);
  useEffect(() => {
    const check = () => void checkLock();
    const onActivity = () => void touchActivity();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pointerdown', onActivity);
    window.addEventListener('keydown', onActivity);
    const poll = setInterval(check, 5000);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
      clearInterval(poll);
    };
  }, [checkLock]);
}
