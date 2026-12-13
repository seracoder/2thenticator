import { cx } from './cx';

/** Horizontal group filter ("All", "Work", ...). Renders nothing when there are no groups. */
export function GroupChips({
  groups,
  selected,
  onSelect,
}: {
  groups: string[];
  selected: string | null;
  onSelect: (group: string | null) => void;
}) {
  if (groups.length === 0) return null;
  const chip = (label: string, value: string | null) => (
    <button
      key={label}
      type="button"
      aria-pressed={selected === value}
      className={cx(
        'shrink-0 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors',
        selected === value ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-ink2 hover:bg-surface2',
      )}
      onClick={() => onSelect(value)}
    >
      {label}
    </button>
  );
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filter by group">
      {chip('All', null)}
      {groups.map((g) => chip(g, g))}
    </div>
  );
}
