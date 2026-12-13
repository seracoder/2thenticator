import { useMemo, useRef, useState } from 'react';
import { Dialog, ghostButton, inputClass } from './Dialog';
import { BrandSvg, ServiceIcon } from './ServiceIcon';
import { cx } from './cx';
import { getBrandBySlug, listBrandIcons } from '../platform/icons';
import { fileToIconDataUrl } from '../lib/image';
import { toast } from '../state/toast';

const ALL_ICONS = listBrandIcons();

/**
 * Manual icon override controls: auto (issuer-based), pick a bundled brand,
 * paste an https image URL, or upload an image (stored downscaled in the vault).
 */
const iconBtn =
  'inline-flex items-center justify-center rounded-lg border border-line bg-surface px-2 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors hover:bg-surface2';

export function IconPickerField({
  issuer,
  icon,
  iconUrl,
  onChange,
}: {
  issuer: string;
  icon?: string;
  iconUrl?: string;
  onChange: (next: { icon?: string; iconUrl?: string }) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [urlOpen, setUrlOpen] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ALL_ICONS;
    return ALL_ICONS.filter((i) => i.title.toLowerCase().includes(q) || i.slug.includes(q));
  }, [query]);

  const isAuto = !icon && !iconUrl;

  const upload = async (file: File) => {
    try {
      const dataUrl = await fileToIconDataUrl(file);
      onChange({ iconUrl: dataUrl });
    } catch {
      toast('Could not read that image', 'error');
    }
  };

  return (
    <div className="mb-3">
      <span className="mb-1 block text-[12px] font-medium text-ink2">Icon</span>
      <div className="flex items-center gap-2">
        <ServiceIcon issuer={issuer || '?'} iconSlug={icon} iconUrl={iconUrl} size={36} />
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5">
          <button
            type="button"
            className={cx(iconBtn, isAuto && 'border-accent text-accent-text')}
            onClick={() => {
              onChange({});
              setUrlOpen(false);
            }}
          >
            Auto
          </button>
          <button
            type="button"
            className={cx(iconBtn, !!icon && 'border-accent text-accent-text')}
            onClick={() => setPickerOpen(true)}
          >
            Choose…
          </button>
          <button
            type="button"
            className={cx(iconBtn, !!iconUrl && !iconUrl.startsWith('data:') && 'border-accent text-accent-text')}
            onClick={() => {
              setUrlOpen((v) => !v);
              setUrlDraft(iconUrl?.startsWith('https://') ? iconUrl : '');
            }}
          >
            URL…
          </button>
          <button
            type="button"
            className={cx(iconBtn, !!iconUrl?.startsWith('data:') && 'border-accent text-accent-text')}
            onClick={() => fileRef.current?.click()}
          >
            Upload…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {urlOpen && (
        <p className="mt-2 text-[12px] text-ink3">The image is loaded from that address each time the code is shown. Use Upload to keep everything offline.</p>
      )}
      {urlOpen && (
        <div className="mt-2 flex gap-2">
          <input
            className={cx(inputClass, 'text-[12px]')}
            placeholder="https://example.com/logo.png"
            value={urlDraft}
            spellCheck={false}
            onChange={(e) => setUrlDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && urlDraft.trim()) {
                onChange({ iconUrl: urlDraft.trim() });
                setUrlOpen(false);
              }
            }}
          />
          <button
            type="button"
            className={cx(ghostButton, 'px-2 py-1.5 text-[12px]')}
            disabled={!urlDraft.trim()}
            onClick={() => {
              onChange({ iconUrl: urlDraft.trim() });
              setUrlOpen(false);
            }}
          >
            Apply
          </button>
        </div>
      )}

      <Dialog open={pickerOpen} onClose={() => setPickerOpen(false)} title="Choose an icon" width={Math.min(420, window.innerWidth - 32)}>
        <input
          className={cx(inputClass, 'mb-3')}
          placeholder="Search icons…"
          value={query}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="grid max-h-64 grid-cols-[repeat(auto-fill,minmax(48px,1fr))] gap-1 overflow-y-auto">
          {filtered.map((brand) => (
            <button
              key={brand.slug}
              type="button"
              title={brand.title}
              aria-label={brand.title}
              className={cx(
                'flex items-center justify-center rounded-xl border-2 p-1.5 transition-colors hover:bg-surface2',
                icon === brand.slug ? 'border-accent' : 'border-transparent',
              )}
              onClick={() => {
                onChange({ icon: brand.slug });
                setPickerOpen(false);
                setQuery('');
              }}
            >
              <BrandTile slug={brand.slug} />
            </button>
          ))}
          {filtered.length === 0 && (
            <p className="col-span-full py-6 text-center text-[12px] text-ink3">
              No bundled icon matches - use URL… or Upload… instead.
            </p>
          )}
        </div>
      </Dialog>
    </div>
  );
}

function BrandTile({ slug }: { slug: string }) {
  const brand = getBrandBySlug(slug);
  if (!brand) return null;
  return (
    <span
      className="flex h-8 w-8 items-center justify-center rounded-lg"
      style={{ background: brand.paths ? '#ffffff' : `#${brand.hex}` }}
    >
      <BrandSvg icon={brand} px={20} />
    </span>
  );
}
