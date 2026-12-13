// Icon resolution: bundled brands first (offline), then - when the user allows it -
// Simple Icons CDN, then favicons (DuckDuckGo → Google), then a letter avatar.
// The component walks the candidate list with <img onerror>.
import brandData from '../core/brand-icons.generated.json';

export interface BrandIcon {
  title: string;
  hex: string;
  viewBox: string;
  path?: string; // single-fill: render white on a `hex` tile
  paths?: { path: string; fill: string }[]; // multi-color: render on a neutral tile
}

const icons = brandData.icons as Record<string, BrandIcon>;
const aliases = brandData.aliases as Record<string, string>;

/** lowercase, strip everything but a-z0-9 - used for issuer matching everywhere. */
export function normalizeIssuer(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Looks up one bundled brand by its exact slug (for manual icon overrides). */
export function getBrandBySlug(slug: string): BrandIcon | null {
  return icons[slug] ?? null;
}

/** The full bundled set, sorted by display title - for the icon picker. */
export function listBrandIcons(): Array<{ slug: string; title: string; hex: string }> {
  return Object.entries(icons)
    .map(([slug, i]) => ({ slug, title: i.title, hex: i.hex }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

export function findBrandIcon(issuer: string): BrandIcon | null {
  const key = normalizeIssuer(issuer);
  if (!key) return null;
  const direct = icons[key] ?? icons[aliases[key] ?? ''];
  if (direct) return direct;
  // Longest-alias substring match, both directions, min length 4 to avoid noise.
  const aliasEntries = Object.entries(aliases).sort((a, b) => b[0].length - a[0].length);
  for (const [alias, slug] of aliasEntries) {
    if (alias.length >= 4 && (key.includes(alias) || (alias.includes(key) && key.length >= 4))) {
      return icons[slug] ?? null;
    }
  }
  for (const [slug, icon] of Object.entries(icons)) {
    if (slug.length >= 4 && key.includes(slug)) return icon;
  }
  return null;
}

/** Extracts a plausible domain from an issuer for favicon lookups ("mega.nz" → mega.nz). */
export function guessDomain(issuer: string): string | null {
  const trimmed = issuer.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(trimmed)) return trimmed.replace(/^www\./, '');
  return null;
}

export type IconCandidate =
  | { kind: 'brand'; icon: BrandIcon }
  | { kind: 'url'; url: string } // manual override: https or data:image URL
  | { kind: 'cdn'; url: string; slug: string }
  | { kind: 'favicon'; url: string }
  | { kind: 'letter'; letter: string; color: string };

const LETTER_COLORS = [
  '#6d4aff', '#e5484d', '#30a46c', '#0090ff', '#b08bff', '#f5a623',
  '#e93d82', '#00b2a9', '#7d6818', '#5273e0',
];

export function letterColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return LETTER_COLORS[Math.abs(hash) % LETTER_COLORS.length]!;
}

/**
 * Ordered candidates for an issuer. The first is always resolvable offline
 * (bundled brand or letter avatar); CDN/favicon entries sit in the middle when
 * network icons are allowed.
 */
export function iconCandidates(issuer: string, allowNetwork: boolean): IconCandidate[] {
  const name = issuer.trim();
  const key = normalizeIssuer(name);
  const out: IconCandidate[] = [];

  const brand = findBrandIcon(name);
  if (brand) out.push({ kind: 'brand', icon: brand });

  if (allowNetwork && key.length >= 2) {
    out.push({ kind: 'cdn', url: `https://cdn.simpleicons.org/${key}`, slug: key });
  }
  if (allowNetwork) {
    const domain = guessDomain(name);
    if (domain) {
      out.push({ kind: 'favicon', url: `https://icons.duckduckgo.com/ip3/${domain}.ico` });
      out.push({ kind: 'favicon', url: `https://www.google.com/s2/favicons?domain=${domain}&sz=64` });
    }
  }
  out.push({
    kind: 'letter',
    letter: (name[0] ?? '?').toUpperCase(),
    color: letterColor(name || '?'),
  });
  return out;
}
