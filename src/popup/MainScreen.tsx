import { useEffect, useMemo, useState } from 'react';
import { Logo } from '../components/Logo';
import { EntryCard } from '../components/EntryCard';
import { AddSheet } from '../components/AddSheet';
import { EditEntryDialog } from '../components/EditEntryDialog';
import { GroupChips } from '../components/GroupChips';
import { BackupBanner } from '../components/BackupBanner';
import { SyncNotice } from '../components/SyncNotice';
import { useNow } from '../hooks/useNow';
import { useCodes } from '../hooks/useCodes';
import { useSettings } from '../state/settings';
import { useVault } from '../state/vault-store';
import { activeEntries, filterByGroup, groupNames, searchEntries, sortEntries, type Entry } from '../core/entries';
import { matchSite } from '../core/domain';
import { touchActivity } from '../core/vault';
import { activeTabHost } from '../lib/autofill';
import { openManager } from '../lib/nav';
import { cx } from '../components/cx';

export function MainScreen() {
  const entries = useVault((s) => s.entries);
  const lock = useVault((s) => s.lock);
  const sort = useSettings((s) => s.sort);
  const now = useNow(500);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [host, setHost] = useState<string | null>(null);

  // The page the popup was opened on (activeTab grants access to its URL).
  useEffect(() => {
    void activeTabHost().then(setHost);
  }, []);

  const live = useMemo(() => activeEntries(entries), [entries]);
  const groups = useMemo(() => groupNames(entries), [entries]);
  const filtered = useMemo(
    () => sortEntries(searchEntries(filterByGroup(live, group), query), sort),
    [live, group, query, sort],
  );
  // Entries that belong to the current website go in their own section at the top.
  const forSite = useMemo(
    () => (host && !query ? filtered.filter((e) => ['domain', 'name'].includes(matchSite(e, host))) : []),
    [filtered, host, query],
  );
  const rest = useMemo(() => filtered.filter((e) => !forSite.includes(e)), [filtered, forSite]);
  const codes = useCodes(filtered, now);

  const renderCard = (entry: Entry, siteMatched = false) => (
    <EntryCard
      key={entry.id}
      entry={entry}
      code={codes.get(entry.id)}
      now={now}
      onEdit={setEditing}
      siteMatched={siteMatched}
      draggingId={draggingId}
      onDragStartEntry={sort === 'custom' && !query && !group && !siteMatched ? setDraggingId : undefined}
    />
  );

  const SearchIcon = (
    <svg className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink3" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );

  return (
    <>
      <header className="flex items-center justify-between px-4 pt-3.5 pb-2">
        <Logo />
        <div className="flex items-center gap-1">
          <HeaderButton label="Manage & settings" onClick={() => openManager()}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
            </svg>
          </HeaderButton>
          <HeaderButton label="Lock now" onClick={() => void lock()}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="4" y="10" width="16" height="11" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            </svg>
          </HeaderButton>
        </div>
      </header>

      <div className="flex items-center gap-2 px-4 pb-2.5">
        <button
          className="flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-strong"
          onClick={() => setAddOpen(true)}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
            <path d="M12 5v14M5 12h14" />
          </svg>
          New
        </button>
        <div className="relative flex-1">
          {SearchIcon}
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              void touchActivity();
            }}
            placeholder="Search"
            aria-label="Search entries"
            className="h-9 w-full rounded-full border border-line bg-surface pr-3 pl-8 text-[13px] placeholder:text-ink3 focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      {groups.length > 0 && (
        <div className="px-4 pb-2">
          <GroupChips groups={groups} selected={group} onSelect={setGroup} />
        </div>
      )}

      <main className="flex-1 space-y-2 overflow-y-auto px-4 pb-4">
        <SyncNotice />
        <BackupBanner />
        {filtered.length === 0 ? (
          <EmptyState hasEntries={live.length > 0} query={query} onAdd={() => setAddOpen(true)} onManage={() => openManager('data')} />
        ) : (
          <>
            {forSite.length > 0 && (
              <>
                <h2 className="px-0.5 pt-0.5 text-[12px] font-semibold text-ink2">For {host}</h2>
                {forSite.map((e) => renderCard(e, true))}
                {rest.length > 0 && <h2 className="px-0.5 pt-2 text-[12px] font-semibold text-ink2">All codes</h2>}
              </>
            )}
            {rest.map((e) => renderCard(e))}
          </>
        )}
      </main>

      <AddSheet open={addOpen} onClose={() => setAddOpen(false)} />
      <EditEntryDialog entry={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function HeaderButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      aria-label={label}
      title={label}
      className="rounded-lg p-2 text-ink2 transition-colors hover:bg-surface2 hover:text-ink"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function EmptyState({
  hasEntries,
  query,
  onAdd,
  onManage,
}: {
  hasEntries: boolean;
  query: string;
  onAdd: () => void;
  onManage: () => void;
}) {
  return (
    <div className="card anim-pop mt-6 px-6 py-8 text-center">
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="4" y="10" width="16" height="11" rx="2" />
          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
        </svg>
      </div>
      {query ? (
        <p className="text-[13px] text-ink2">No entries match “{query}”.</p>
      ) : hasEntries ? (
        <p className="text-[13px] text-ink2">Nothing in this group, or everything is in the trash - check Manage.</p>
      ) : (
        <>
          <h2 className="text-[15px] font-semibold">Welcome to 2thenticator</h2>
          <p className="mx-auto mt-1.5 max-w-[280px] text-[13px] leading-relaxed text-ink2">
            Add your first 2FA code by pasting an <span className="font-mono text-[12px]">otpauth://</span> link,
            scanning a QR on your screen, or entering the secret manually.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button
              className="rounded-full bg-accent px-4 py-2 text-[13px] font-semibold text-on-accent hover:bg-accent-strong"
              onClick={onAdd}
            >
              Add first code
            </button>
            <button className={cx('rounded-full border border-line px-4 py-2 text-[13px] font-medium hover:bg-surface2')} onClick={onManage}>
              Import from another app
            </button>
          </div>
        </>
      )}
    </div>
  );
}
