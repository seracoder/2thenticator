import { useEffect, useRef, type ReactNode } from 'react';
import { cx } from './cx';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function Dialog({
  open,
  onClose,
  title,
  children,
  width = 460,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Parents pass a fresh onClose on every render (and the popup re-renders twice a second for the
  // countdown). Keep it in a ref so the focus effect below runs ONLY when the dialog opens/closes -
  // otherwise it re-ran constantly, stealing focus and scrolling the dialog back to the top.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Focus management: move focus in once, keep Tab inside, restore focus on close.
  useEffect(() => {
    if (!open) return;
    const node = ref.current;
    if (!node) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);

    if (!node.contains(document.activeElement)) {
      // Prefer a text field (so you can type/paste immediately); otherwise the first control.
      const field = focusables().find((el) => /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
      (field ?? focusables()[0] ?? node).focus({ preventScroll: true });
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation(); // only the innermost dialog closes
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      e.stopPropagation();
      const f = focusables();
      if (!f.length) {
        e.preventDefault();
        return;
      }
      const first = f[0]!;
      const last = f[f.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === node)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    node.addEventListener('keydown', onKey);
    return () => {
      node.removeEventListener('keydown', onKey);
      previouslyFocused?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      className="anim-fade fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[8px]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        tabIndex={-1}
        className="anim-pop card max-h-full overflow-y-auto p-5 focus:outline-none"
        style={{ width, maxWidth: '100%' }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <h2 className="mb-4 text-[15px] font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export const inputClass = cx(
  'w-full rounded-lg border border-line-strong bg-app px-3 py-2 text-[13px]',
  'placeholder:text-ink3 focus:border-accent focus:outline-none',
);

export const buttonClass = cx(
  'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium',
  'transition-colors disabled:cursor-not-allowed disabled:opacity-50',
);

export const primaryButton = cx(buttonClass, 'bg-accent text-on-accent hover:bg-accent-strong');
export const ghostButton = cx(buttonClass, 'border border-line bg-surface hover:bg-surface2');
export const dangerButton = cx(buttonClass, 'bg-danger/10 text-danger hover:bg-danger/20');

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="mb-3 block">
      <span className="mb-1 block text-[12px] font-medium text-ink2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-ink3">{hint}</span>}
    </label>
  );
}
