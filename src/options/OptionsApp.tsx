import { useEffect, useState } from 'react';
import { useSettings } from '../state/settings';
import { useVault } from '../state/vault-store';
import { useTheme } from '../hooks/useNow';
import { useLockWatcher } from '../hooks/useLockWatcher';
import { Logo } from '../components/Logo';
import { PasswordField } from '../components/PasswordField';
import { primaryButton } from '../components/Dialog';
import { Toasts } from '../components/Toasts';
import { EntriesView } from './EntriesView';
import { TrashView } from './TrashView';
import { SecurityView } from './SecurityView';
import { SyncView } from './SyncView';
import { AppearanceView } from './AppearanceView';
import { DataView } from './DataView';
import { AboutView } from './AboutView';
import { cx } from '../components/cx';
import type { ManagerRoute } from '../lib/nav';

const NAV: Array<[ManagerRoute, string]> = [
  ['entries', 'Entries'],
  ['trash', 'Trash'],
  ['security', 'Security'],
  ['sync', 'Sync'],
  ['appearance', 'Appearance'],
  ['data', 'Import / Export'],
  ['about', 'About'],
];

function routeFromHash(): ManagerRoute {
  const h = location.hash.replace('#', '') as ManagerRoute;
  return NAV.some(([key]) => key === h) ? h : 'entries';
}

export function OptionsApp() {
  const [route, setRoute] = useState<ManagerRoute>(routeFromHash);
  const theme = useSettings((s) => s.theme);
  const loadSettings = useSettings((s) => s.load);
  const init = useVault((s) => s.init);
  const status = useVault((s) => s.status);
  const unlock = useVault((s) => s.unlock);
  const [pass, setPass] = useState('');
  const [unlockError, setUnlockError] = useState(false);
  const [busy, setBusy] = useState(false);

  useTheme(theme);
  useLockWatcher();
  useEffect(() => {
    void loadSettings();
    void init();
  }, [loadSettings, init]);

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (next: ManagerRoute) => {
    setRoute(next);
    history.replaceState(null, '', `#${next}`);
  };

  const submitUnlock = async () => {
    if (!pass || busy) return;
    setBusy(true);
    setUnlockError(false);
    try {
      await unlock(pass);
      setPass('');
    } catch {
      setUnlockError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-app text-ink">
      <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-line bg-surface px-3 py-4">
        <div className="px-2 pb-4">
          <Logo />
        </div>
        <nav className="flex-1 space-y-0.5" aria-label="Sections">
          {NAV.map(([key, label]) => (
            <button
              key={key}
              aria-current={route === key ? 'page' : undefined}
              className={cx(
                'block w-full rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors',
                route === key ? 'bg-accent-soft text-accent-text' : 'text-ink2 hover:bg-surface2 hover:text-ink',
              )}
              onClick={() => go(key)}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="px-3 text-[12px] text-ink3">
          {status === 'unlocked' ? 'Vault unlocked' : status === 'setup' ? 'Vault not created' : 'Vault locked'}
        </div>
      </aside>

      <main className="mx-auto w-full max-w-3xl px-8 py-8">
        {status === 'loading' ? (
          <div className="flex h-64 items-center justify-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-line border-t-accent" />
          </div>
        ) : status === 'setup' ? (
          <div className="card mx-auto mt-20 max-w-sm p-6 text-center">
            <h1 className="text-[16px] font-semibold">No vault yet</h1>
            <p className="mt-1 text-[13px] text-ink2">Click the 2thenticator toolbar icon to create your vault.</p>
          </div>
        ) : status === 'locked' ? (
          <form
            className={cx('card mx-auto mt-20 max-w-sm p-6 text-center', unlockError && 'anim-shake')}
            onSubmit={(e) => {
              e.preventDefault();
              void submitUnlock();
            }}
          >
            <h1 className="text-[16px] font-semibold">Vault locked</h1>
            <p className="mt-1 text-[13px] text-ink2">Unlock to manage your entries.</p>
            <div className="mt-4 text-left">
              <PasswordField
                value={pass}
                onChange={setPass}
                placeholder="Master password"
                autoFocus
                autoComplete="current-password"
              />
            </div>
            {unlockError && <p className="mt-2 text-left text-[12px] font-medium text-danger">Wrong password.</p>}
            <button type="submit" className={`${primaryButton} mt-3 w-full`} disabled={busy || !pass}>
              {busy ? 'Decrypting…' : 'Unlock'}
            </button>
          </form>
        ) : (
          <>
            {route === 'entries' && <EntriesView />}
            {route === 'trash' && <TrashView />}
            {route === 'security' && <SecurityView />}
            {route === 'sync' && <SyncView />}
            {route === 'appearance' && <AppearanceView />}
            {route === 'data' && <DataView />}
            {route === 'about' && <AboutView />}
          </>
        )}
      </main>
      <Toasts />
    </div>
  );
}
