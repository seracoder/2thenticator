import { useEffect, useRef, useState } from 'react';
import type { Entry } from '../core/entries';
import type { CodeResult } from '../core/otp';
import { CodeText } from './CodeText';
import { Dialog, ghostButton, primaryButton } from './Dialog';
import { ServiceIcon } from './ServiceIcon';
import { TimerRing } from './TimerRing';
import { cx } from './cx';
import { toast } from '../state/toast';
import { useVault } from '../state/vault-store';
import { copyWithAutoClear } from '../lib/clipboard';
import { autofillCode } from '../lib/autofill';
import { knownDomain } from '../core/domain';

export interface EntryCardProps {
  entry: Entry;
  code?: CodeResult;
  now: number;
  variant?: 'list' | 'grid';
  onEdit: (entry: Entry) => void;
  onDragStartEntry?: (id: string | null) => void;
  draggingId?: string | null;
  /** The page open in the active tab belongs to this entry: show a one-click Fill button. */
  siteMatched?: boolean;
}

export function EntryCard({ entry, code, now, variant = 'list', onEdit, onDragStartEntry, draggingId, siteMatched }: EntryCardProps) {
  const { updateEntry, softDelete, reorder, moveEntry, bumpHotpCounter } = useVault();
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [mismatchHost, setMismatchHost] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [menuOpen]);

  const current = code?.code ?? null;
  const next = code?.nextCode ?? null;
  const remaining = code ? Math.max(0, (code.expiresAt - now) / 1000) : entry.period;
  const isSteam = entry.type === 'steam';
  const isHotp = entry.type === 'hotp';
  const name = entry.issuer || entry.label || 'Untitled';

  const flash = () => {
    setCopied(true);
    setTimeout(() => setCopied(false), 900);
  };

  const copyCurrent = async () => {
    if (!current) return;
    await copyWithAutoClear(current);
    if (isHotp) await bumpHotpCounter(entry.id);
    toast(`Copied ${current}`, 'success');
    flash();
  };

  const copyNext = async () => {
    if (!next) return;
    await copyWithAutoClear(next);
    toast(`Copied next: ${next}`, 'success');
    flash();
  };

  const fill = async (force = false) => {
    if (!current) return;
    const result = await autofillCode(current, entry, force);
    if (result.ok) {
      if (isHotp) await bumpHotpCounter(entry.id);
      toast(`Filled into page: ${current}`, 'success');
    } else if (result.reason === 'mismatch') setMismatchHost(result.host ?? 'this page');
    else if (result.reason === 'no-input') toast('No code field found on the page', 'error');
    else toast('Autofill is not available on this page', 'error');
  };

  const draggable = !!onDragStartEntry;
  const menuItems: Array<{ label: string; action: () => void; danger?: boolean }> = [
    ...(next && !isHotp ? [{ label: 'Copy next code', action: copyNext }] : []),
    { label: 'Autofill on page', action: () => void fill() },
    { label: 'Edit', action: () => onEdit(entry) },
    {
      label: entry.favorite ? 'Unpin' : 'Pin to top',
      action: () => void updateEntry(entry.id, { favorite: !entry.favorite }),
    },
    ...(draggable
      ? [
          { label: 'Move up', action: () => void moveEntry(entry.id, -1) },
          { label: 'Move down', action: () => void moveEntry(entry.id, 1) },
        ]
      : []),
    { label: 'Move to trash', action: () => void softDelete(entry.id), danger: true },
  ];

  const subtitle =
    entry.label && entry.label !== entry.issuer ? entry.label : entry.type === 'totp' ? '' : isHotp ? `HOTP · counter ${entry.counter ?? 0}` : 'Steam Guard';

  return (
    <div
      className={cx(
        'card group relative px-3.5 py-3 transition-shadow hover:shadow-pop/40',
        variant === 'grid' && 'w-full',
        dragOver && 'ring-2 ring-accent',
        draggingId === entry.id && 'opacity-40',
        siteMatched && 'border-accent',
      )}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', entry.id);
        onDragStartEntry?.(entry.id);
      }}
      onDragEnd={() => onDragStartEntry?.(null)}
      onDragOver={(e) => {
        if (draggingId && draggingId !== entry.id) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const draggedId = e.dataTransfer.getData('text/plain');
        if (draggedId && draggedId !== entry.id) void reorder(draggedId, entry.id);
        onDragStartEntry?.(null);
      }}
    >
      <div className="flex items-center gap-3">
        <ServiceIcon issuer={name} iconSlug={entry.icon} iconUrl={entry.iconUrl} size={variant === 'grid' ? 44 : 36} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[14px] font-semibold">{name}</span>
            {entry.favorite && (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="var(--accent)" aria-label="Pinned">
                <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2z" />
              </svg>
            )}
            {entry.note && (
              <span title={entry.note} aria-label="Has a note" className="text-ink3">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
                  <path d="M14 3v6h6M8 13h8M8 17h5" />
                </svg>
              </span>
            )}
          </div>
          <div className="truncate text-[12px] text-ink2">{subtitle}</div>
        </div>

        {siteMatched && (
          <button
            className="rounded-full bg-accent px-3 py-1 text-[12px] font-semibold text-on-accent hover:bg-accent-strong"
            aria-label={`Fill code for ${name} on this page`}
            onClick={() => void fill()}
          >
            Fill
          </button>
        )}

        {isHotp ? (
          <span className="rounded-full bg-accent-soft px-2.5 py-1 text-[12px] font-semibold text-accent-text tabular-nums">
            #{entry.counter ?? 0}
          </span>
        ) : (
          <TimerRing remaining={remaining} total={entry.period} />
        )}

        <div className="relative" ref={menuRef}>
          <button
            aria-label={`Menu for ${name}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="rounded-md p-1.5 text-ink3 opacity-70 transition-opacity group-hover:opacity-100 hover:bg-surface2 hover:text-ink focus:opacity-100"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="5" r="1.8" />
              <circle cx="12" cy="12" r="1.8" />
              <circle cx="12" cy="19" r="1.8" />
            </svg>
          </button>
          {menuOpen && (
            <div role="menu" className="anim-pop absolute right-0 top-8 z-30 w-44 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-pop">
              {menuItems.map((item) => (
                <button
                  key={item.label}
                  role="menuitem"
                  className={cx(
                    'block w-full px-3.5 py-2 text-left text-[13px] hover:bg-surface2',
                    item.danger ? 'text-danger' : 'text-ink',
                  )}
                  onClick={() => {
                    setMenuOpen(false);
                    item.action();
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-1.5 flex items-end justify-between gap-2">
        <button
          className="cursor-pointer text-left transition-opacity active:opacity-60"
          onClick={copyCurrent}
          title="Click to copy"
          aria-label={`Copy code for ${name}`}
        >
          {current ? (
            <CodeText code={current} className={copied ? 'text-accent-text' : undefined} />
          ) : (
            <span className="font-mono text-[26px] text-danger">invalid secret</span>
          )}
        </button>
        {!isHotp && (
          <button
            className="cursor-pointer rounded-md px-1.5 py-0.5 text-right transition-colors hover:bg-surface2"
            onClick={copyNext}
            title="Click to copy the next code"
            aria-label={`Copy next code for ${name}`}
          >
            <span className="block text-[12px] font-medium tracking-wide text-ink3 uppercase">Next</span>
            {next ? <CodeText code={next} size="sm" /> : <span className="text-[13px] text-ink3">-</span>}
          </button>
        )}
      </div>
      {isSteam && <div className="mt-0.5 text-[12px] text-ink3">Steam Guard format</div>}

      <Dialog open={mismatchHost !== null} onClose={() => setMismatchHost(null)} title="This isn’t the usual website" width={340}>
        <p className="text-[13px] leading-relaxed text-ink2">
          <b>{name}</b> is set up for <b>{knownDomain(entry) ?? 'another site'}</b>, but this page is on{' '}
          <b className="break-all">{mismatchHost}</b>. A look-alike site can steal a code you type into it.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button className={primaryButton} onClick={() => setMismatchHost(null)}>
            Don’t fill
          </button>
          <button
            className={ghostButton}
            onClick={() => {
              setMismatchHost(null);
              void fill(true);
            }}
          >
            Fill anyway
          </button>
        </div>
      </Dialog>
    </div>
  );
}
