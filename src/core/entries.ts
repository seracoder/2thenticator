import type { OtpAlgorithm, OtpType } from './otp';

export interface Entry {
  id: string;
  issuer: string;
  label: string;
  secret: string; // normalized base32
  type: OtpType;
  algorithm: OtpAlgorithm;
  digits: number;
  period: number;
  counter?: number; // HOTP only
  icon?: string; // manual override: bundled brand slug
  iconUrl?: string; // manual override: https URL or data:image/* (uploaded)
  domain?: string; // website the code belongs to (e.g. "github.com") - enables site matching + phishing check
  note?: string; // free text, e.g. where the recovery codes are
  group?: string; // folder / group name
  favorite: boolean;
  order: number;
  deletedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

/** Record that an entry was permanently deleted, so the deletion can sync instead of being undone. */
export interface Tombstone {
  id: string;
  at: number; // epoch ms
}

export interface VaultData {
  version: 1;
  entries: Entry[];
  /** Permanent deletions (sync). Optional: absent in vaults created before sync existed. */
  tombstones?: Tombstone[];
}

export function newId(): string {
  return crypto.randomUUID();
}

/**
 * Validates a manual icon choice. A custom URL wins over a brand slug; only
 * https: and data:image/ URLs are accepted (never javascript: etc).
 */
export function sanitizeIconOverride(
  icon?: string | null,
  iconUrl?: string | null,
): { icon?: string; iconUrl?: string } {
  const url = iconUrl?.trim();
  if (url && /^(https:\/\/|data:image\/)/i.test(url)) {
    return { iconUrl: url };
  }
  const slug = icon?.trim();
  return slug ? { icon: slug } : {};
}

export function makeEntry(partial: Partial<Entry> & { secret: string }): Entry {
  const now = Date.now();
  return {
    id: partial.id ?? newId(),
    issuer: partial.issuer?.trim() ?? '',
    label: partial.label?.trim() ?? '',
    secret: partial.secret,
    type: partial.type ?? 'totp',
    algorithm: partial.algorithm ?? 'SHA1',
    digits: partial.digits ?? 6,
    period: partial.period ?? 30,
    counter: partial.counter,
    icon: partial.icon,
    iconUrl: partial.iconUrl,
    domain: partial.domain || undefined,
    note: partial.note?.trim() || undefined,
    group: partial.group?.trim() || undefined,
    favorite: partial.favorite ?? false,
    order: partial.order ?? now,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function searchEntries(entries: Entry[], query: string): Entry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  return entries.filter(
    (e) =>
      e.issuer.toLowerCase().includes(q) ||
      e.label.toLowerCase().includes(q) ||
      (e.group ?? '').toLowerCase().includes(q) ||
      (e.domain ?? '').includes(q),
  );
}

/** Sorted, de-duplicated group names in use by live entries. */
export function groupNames(entries: Entry[]): string[] {
  const set = new Set<string>();
  for (const e of entries) if (!e.deletedAt && e.group) set.add(e.group);
  return [...set].sort((a, b) => a.localeCompare(b));
}

export function filterByGroup(entries: Entry[], group: string | null): Entry[] {
  return group ? entries.filter((e) => e.group === group) : entries;
}

const OTP_TYPES = ['totp', 'hotp', 'steam'] as const;
const ALGOS = ['SHA1', 'SHA256', 'SHA512'] as const;

/**
 * Coerces an untrusted object (e.g. from a restored backup) into a well-formed Entry,
 * or null if it can't be a usable entry. Unknown fields are dropped.
 */
export function sanitizeEntry(raw: unknown): Entry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.secret !== 'string' || !/^[A-Za-z2-7=\s-]+$/.test(r.secret) || r.secret.length > 512) return null;
  const type = OTP_TYPES.includes(r.type as never) ? (r.type as Entry['type']) : 'totp';
  const algorithm = ALGOS.includes(r.algorithm as never) ? (r.algorithm as Entry['algorithm']) : 'SHA1';
  const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : '');
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const digits = [5, 6, 7, 8].includes(r.digits as number) ? (r.digits as number) : type === 'steam' ? 5 : 6;
  const now = Date.now();
  const icon = sanitizeIconOverride(str(r.icon, 80), str(r.iconUrl, 200_000));
  return {
    id: typeof r.id === 'string' && r.id ? r.id.slice(0, 80) : newId(),
    issuer: str(r.issuer),
    label: str(r.label),
    secret: r.secret.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, ''),
    type,
    algorithm,
    digits,
    period: Math.max(1, Math.min(3600, Math.round(num(r.period, 30)))),
    counter: type === 'hotp' ? Math.max(0, Math.round(num(r.counter, 0))) : undefined,
    ...icon,
    domain: str(r.domain, 253) || undefined,
    note: str(r.note, 4000) || undefined,
    group: str(r.group, 80) || undefined,
    favorite: r.favorite === true,
    order: num(r.order, now),
    deletedAt: typeof r.deletedAt === 'number' ? r.deletedAt : null,
    createdAt: num(r.createdAt, now),
    updatedAt: num(r.updatedAt, now),
  };
}

export type SortMode = 'custom' | 'issuer' | 'recent';

export function sortEntries(entries: Entry[], mode: SortMode): Entry[] {
  const sorted = [...entries];
  sorted.sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    switch (mode) {
      case 'issuer':
        return (a.issuer || a.label).localeCompare(b.issuer || b.label);
      case 'recent':
        return b.updatedAt - a.updatedAt;
      default:
        return a.order - b.order;
    }
  });
  return sorted;
}

export function activeEntries(entries: Entry[]): Entry[] {
  return entries.filter((e) => !e.deletedAt);
}

export function trashedEntries(entries: Entry[]): Entry[] {
  return entries.filter((e) => e.deletedAt !== null);
}

/** Identity of an account for duplicate detection (import, sync join). */
export function dupKey(e: Pick<Entry, 'type' | 'secret' | 'issuer' | 'label'>): string {
  return `${e.type}:${e.secret}:${e.issuer.toLowerCase()}:${e.label.toLowerCase()}`;
}
