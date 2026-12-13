import { ServiceIcon } from '../components/ServiceIcon';
import { dangerButton, ghostButton } from '../components/Dialog';
import { useVault } from '../state/vault-store';
import { trashedEntries } from '../core/entries';
import { toast } from '../state/toast';

export function TrashView() {
  const entries = useVault((s) => s.entries);
  const restore = useVault((s) => s.restore);
  const purge = useVault((s) => s.purge);
  const emptyTrash = useVault((s) => s.emptyTrash);
  const trashed = trashedEntries(entries).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));

  return (
    <section>
      <div className="mb-5 flex items-center gap-3">
        <h1 className="mr-auto text-[20px] font-bold">Trash ({trashed.length})</h1>
        {trashed.length > 0 && (
          <button
            className={dangerButton}
            onClick={() => void emptyTrash().then(() => toast('Trash emptied', 'success'))}
          >
            Empty trash
          </button>
        )}
      </div>
      {trashed.length === 0 ? (
        <div className="card mt-10 p-10 text-center text-[13px] text-ink2">Trash is empty. Deleted entries land here first.</div>
      ) : (
        <div className="space-y-2.5">
          {trashed.map((entry) => (
            <div key={entry.id} className="card flex items-center gap-3 px-4 py-3">
              <ServiceIcon issuer={entry.issuer || entry.label || '?'} iconSlug={entry.icon} iconUrl={entry.iconUrl} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-semibold">{entry.issuer || entry.label || 'Untitled'}</div>
                <div className="truncate text-[12px] text-ink2">
                  {entry.label}
                  {entry.deletedAt ? ` · deleted ${new Date(entry.deletedAt).toLocaleString()}` : ''}
                </div>
              </div>
              <button className={ghostButton} onClick={() => void restore(entry.id).then(() => toast('Restored', 'success'))}>
                Restore
              </button>
              <button
                className={dangerButton}
                onClick={() => void purge(entry.id).then(() => toast('Deleted forever', 'success'))}
              >
                Delete forever
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="mt-3 text-[12px] text-ink3">Deleted entries remain encrypted in the vault until removed here.</p>
    </section>
  );
}
