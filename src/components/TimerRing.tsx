import { cx } from './cx';

/** Circular countdown ring with the remaining seconds inside (Proton-style). */
export function TimerRing({ remaining, total, size = 34 }: { remaining: number; total: number; size?: number }) {
  const clamped = Math.max(0, Math.min(remaining, total));
  const stroke = 2.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const progress = total > 0 ? clamped / total : 0;
  const urgent = remaining <= 5;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={urgent ? 'var(--danger)' : 'var(--accent)'}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - progress)}
          style={{ transition: 'stroke-dashoffset 400ms linear, stroke 200ms ease' }}
        />
      </svg>
      <span
        className={cx(
          'absolute inset-0 flex items-center justify-center text-[12px] font-semibold tabular-nums',
          urgent ? 'text-danger' : 'text-accent-text',
        )}
      >
        {Math.ceil(Math.max(0, remaining))}
      </span>
    </div>
  );
}
