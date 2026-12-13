import { useEffect, useMemo, useState } from 'react';
import { cx } from './cx';
import { getBrandBySlug, iconCandidates, type IconCandidate } from '../platform/icons';
import { useSettings } from '../state/settings';

const SIZES: Record<number, string> = {
  28: 'h-7 w-7 rounded-lg',
  36: 'h-9 w-9 rounded-[10px]',
  44: 'h-11 w-11 rounded-xl',
  56: 'h-14 w-14 rounded-2xl',
};

export function BrandSvg({ icon, px }: { icon: { viewBox: string; path?: string; paths?: { path: string; fill: string }[] }; px: number }) {
  return (
    <svg width={px} height={px} viewBox={icon.viewBox} aria-hidden="true">
      {icon.paths
        ? icon.paths.map((p, i) => <path key={i} d={p.path} fill={p.fill} />)
        : icon.path && <path d={icon.path} fill="#fff" />}
    </svg>
  );
}

/**
 * Resolves the icon for an entry: a manual override (uploaded/URL image or a
 * picked brand slug) wins, otherwise the auto chain walks bundled brand →
 * Simple Icons CDN → favicons → letter avatar via <img> onerror.
 */
export function ServiceIcon({
  issuer,
  iconSlug,
  iconUrl,
  size = 36,
  className,
}: {
  issuer: string;
  iconSlug?: string;
  iconUrl?: string;
  size?: 28 | 36 | 44 | 56;
  className?: string;
}) {
  const networkIcons = useSettings((s) => s.networkIcons);

  const candidates = useMemo<IconCandidate[]>(() => {
    const auto = iconCandidates(issuer || '?', networkIcons);
    if (iconUrl) return [{ kind: 'url', url: iconUrl }, ...auto];
    if (iconSlug) {
      const brand = getBrandBySlug(iconSlug);
      if (brand) return [{ kind: 'brand', icon: brand }, ...auto];
    }
    return auto;
  }, [issuer, iconSlug, iconUrl, networkIcons]);

  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [candidates]);

  const candidate = candidates[Math.min(index, candidates.length - 1)]!;
  const advance = () => setIndex((i) => Math.min(i + 1, candidates.length - 1));
  const box = SIZES[size];
  const px = Math.round(size * 0.58);
  const manual = iconUrl ? 'url' : iconSlug && getBrandBySlug(iconSlug) ? `slug:${iconSlug}` : 'auto';

  let inner: React.ReactNode;
  switch (candidate.kind) {
    case 'brand': {
      const multi = !!candidate.icon.paths;
      inner = (
        <div
          className={cx('flex items-center justify-center', box)}
          style={{ background: multi ? '#ffffff' : `#${candidate.icon.hex}` }}
        >
          <BrandSvg icon={candidate.icon} px={px} />
        </div>
      );
      break;
    }
    case 'url':
    case 'cdn':
      inner = (
        <div className={cx('flex items-center justify-center bg-white', box)}>
          <img
            src={candidate.url}
            alt=""
            width={px}
            height={px}
            className={cx('object-contain', candidate.kind === 'cdn' ? 'p-1.5' : 'rounded-sm')}
            onError={advance}
          />
        </div>
      );
      break;
    case 'favicon':
      inner = (
        <div className={cx('flex items-center justify-center bg-white', box)}>
          <img src={candidate.url} alt="" width={px} height={px} className="rounded-sm object-contain" onError={advance} />
        </div>
      );
      break;
    default:
      inner = (
        <div
          className={cx('flex items-center justify-center font-semibold text-white', box)}
          style={{ background: candidate.color, fontSize: size * 0.45 }}
        >
          {candidate.letter}
        </div>
      );
  }

  return (
    <div
      className={cx('shrink-0 overflow-hidden select-none', box, className)}
      title={issuer}
      data-icon={manual}
    >
      {inner}
    </div>
  );
}
