import { cx } from './cx';
import { groupCode } from '../core/otp';
import { useSettings } from '../state/settings';

/** Grouped monospace OTP code with optional privacy blur. */
export function CodeText({
  code,
  size = 'lg',
  alwaysBlur = false,
  className,
}: {
  code: string;
  size?: 'lg' | 'sm';
  alwaysBlur?: boolean;
  className?: string;
}) {
  const privacyBlur = useSettings((s) => s.privacyBlur);
  const blur = alwaysBlur || privacyBlur;
  return (
    <span
      className={cx(
        'font-mono font-semibold tracking-tight tabular-nums',
        size === 'lg' ? 'text-[26px] leading-8' : 'text-[13px] leading-4',
        blur && 'blur-[6px] hover:blur-none focus:hover:blur-none',
        className,
      )}
    >
      {groupCode(code)}
    </span>
  );
}
