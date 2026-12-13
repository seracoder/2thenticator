import { useEffect, useState } from 'react';
import { useSettings } from '../state/settings';
import { useVault } from '../state/vault-store';
import { useLockWatcher } from '../hooks/useLockWatcher';
import { useTheme } from '../hooks/useNow';
import { SetupScreen } from './SetupScreen';
import { UnlockScreen } from './UnlockScreen';
import { MainScreen } from './MainScreen';
import { Toasts } from '../components/Toasts';

export function App() {
  const status = useVault((s) => s.status);
  const init = useVault((s) => s.init);
  const theme = useSettings((s) => s.theme);
  const loadSettings = useSettings((s) => s.load);

  useTheme(theme);

  useEffect(() => {
    void loadSettings();
    void init();
  }, [loadSettings, init]);

  // Enforce auto-lock and slide the lock window on activity.
  useLockWatcher();

  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (status !== 'loading') setReady(true);
  }, [status]);

  return (
    <div className="flex h-[600px] w-[380px] flex-col overflow-hidden bg-app text-ink">
      {!ready ? (
        <div className="flex flex-1 items-center justify-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-line border-t-accent" />
        </div>
      ) : status === 'setup' ? (
        <SetupScreen />
      ) : status === 'locked' ? (
        <UnlockScreen />
      ) : (
        <MainScreen />
      )}
      <Toasts />
    </div>
  );
}
