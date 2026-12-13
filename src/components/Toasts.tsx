import { useToast } from '../state/toast';
import { cx } from './cx';

export function Toasts() {
  const toasts = useToast((s) => s.toasts);
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed bottom-3 left-1/2 z-[60] flex w-max max-w-[92vw] -translate-x-1/2 flex-col items-center gap-1.5">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cx(
            'anim-toast rounded-full px-3.5 py-1.5 text-[12px] font-medium shadow-pop',
            t.kind === 'success' && 'bg-[#217a53] text-white',
            t.kind === 'error' && 'bg-danger text-white',
            t.kind === 'info' && 'bg-ink text-app',
          )}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
