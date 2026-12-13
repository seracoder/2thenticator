import { useMemo, useState } from 'react';
import { EntryCard } from '../components/EntryCard';
import { EditEntryDialog } from '../components/EditEntryDialog';
import { AddSheet } from '../components/AddSheet';
import { useNow } from '../hooks/useNow';
import { useCodes } from '../hooks/useCodes';
import { useSettings } from '../state/settings';
import { useVault } from '../state/vault-store';
import { activeEntries, filterByGroup, groupNames, searchEntries, sortEntries, type Entry, type SortMode } from '../core/entries';
import { GroupChips } from '../components/GroupChips';
import { BackupBanner } from '../components/BackupBanner';
import { cx } from '../components/cx';

export function EntriesView() {
  const entries = useVault((s) => s.entries);
  const view = useSettings((s) => s.view);
  const sort = useSettings((s) => s.sort);
  const updateSettings = useSettings((s) => s.update);
  const now = useNow(500);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Entry | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  const groups = useMemo(() => groupNames(entries), [entries]);

  const visible = useMemo(
    () => sortEntries(searchEntries(filterByGroup(activeEntries(entries), group), query), sort),
    [entries, group, query, sort],
  );
  const codes = useCodes(visible, now);

  return (
    <section>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-[20px] font-bold">
          Entries <span className="text-[13px] font-medium text-ink3">({visible.length})</span>
        </h1>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search…"
          className="h-9 w-56 rounded-lg border border-line bg-surface px-3 text-[13px] placeholder:text-ink3 focus:border-accent focus:outline-none"
        />
        <select
          value={sort}
          onChange={(e) => void updateSettings({ sort: e.target.value as SortMode })}
          className="h-9 rounded-lg border border-line bg-surface px-2 text-[13px]"
          aria-label="Sort order"
        >
          <option value="custom">Custom order</option>
          <option value="issuer">By issuer</option>
          <option value="recent">Recently updated</option>
        </select>
        <button
          className="flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-semibold text-on-accent hover:bg-accent-strong"
          onClick={() => setAddOpen(true)}
        >
          + New
        </button>
      </div>

      <BackupBanner className="mb-4" />
      <div className="mb-4">
        <GroupChips groups={groups} selected={group} onSelect={setGroup} />
      </div>

      {visible.length === 0 ? (
        <div className="card mt-10 p-10 text-center text-[13px] text-ink2">
          No entries yet - click <span className="font-semibold text-ink">+ New</span> to add one, or use
          Import / Export in the sidebar.
        </div>
      ) : (
        <div className={cx(view === 'grid' ? 'grid grid-cols-2 gap-3' : 'flex flex-col gap-2.5')}>
          {visible.map((entry) => (
            <EntryCard
              key={entry.id}
              entry={entry}
              code={codes.get(entry.id)}
              now={now}
              variant={view === 'grid' ? 'grid' : 'list'}
              onEdit={setEditing}
              draggingId={draggingId}
              onDragStartEntry={sort === 'custom' && !query && !group ? setDraggingId : undefined}
            />
          ))}
        </div>
      )}

      <AddSheet open={addOpen} onClose={() => setAddOpen(false)} />
      <EditEntryDialog entry={editing} onClose={() => setEditing(null)} />
    </section>
  );
}
