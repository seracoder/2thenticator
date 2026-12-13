// Website matching: which entry belongs to the page the user is on, and whether an autofill
// target looks like a phishing page (entry says github.com, page is github.com.evil.example).
import { guessDomain, normalizeIssuer } from '../platform/icons';
import type { Entry } from './entries';

/** "https://www.GitHub.com:443/login" | "github.com" -> "github.com" ('' if not a valid host). */
export function normalizeDomain(input: string): string {
  let v = input.trim().toLowerCase();
  if (!v) return '';
  v = v.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  v = v.replace(/^www\./, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) ? v : '';
}

/** Hostname of an http(s) URL, or null (chrome://, file://, garbage). */
export function hostFromUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
}

/** True when `host` is the entry domain or one of its subdomains. */
export function domainMatches(entryDomain: string, host: string): boolean {
  const d = normalizeDomain(entryDomain);
  const h = host.toLowerCase().replace(/^www\./, '');
  return !!d && (h === d || h.endsWith(`.${d}`));
}

const GENERIC_LABELS = new Set([
  'www', 'accounts', 'account', 'login', 'signin', 'sign', 'auth', 'sso', 'id', 'my', 'app', 'secure', 'mail', 'web', 'portal', 'console',
]);

/** Loose "issuer name vs hostname" check for entries without an explicit domain. */
export function issuerMatchesHost(issuer: string, host: string): boolean {
  const n = normalizeIssuer(issuer);
  if (n.length < 3) return false;
  const labels = host.toLowerCase().split('.').slice(0, -1); // drop the TLD
  return labels.some((l) => {
    const ln = l.replace(/[^a-z0-9]/g, '');
    if (ln.length < 3 || GENERIC_LABELS.has(ln)) return false;
    return n === ln || (ln.length >= 4 && n.includes(ln)) || (n.length >= 4 && ln.includes(n));
  });
}

/** The domain we hold for an entry: the explicit one, else an issuer that looks like a domain. */
export function knownDomain(entry: Pick<Entry, 'domain' | 'issuer'>): string | null {
  return normalizeDomain(entry.domain ?? '') || guessDomain(entry.issuer) || null;
}

export type SiteMatch =
  | 'domain' // entry has a domain and the page is on it
  | 'name' // no domain, but the issuer name resembles the hostname
  | 'mismatch' // entry has a domain and the page is NOT on it -> warn before filling
  | 'unknown'; // nothing to compare

export function matchSite(entry: Pick<Entry, 'domain' | 'issuer'>, host: string | null): SiteMatch {
  if (!host) return 'unknown';
  const d = knownDomain(entry);
  if (d) return domainMatches(d, host) ? 'domain' : 'mismatch';
  return issuerMatchesHost(entry.issuer, host) ? 'name' : 'unknown';
}
