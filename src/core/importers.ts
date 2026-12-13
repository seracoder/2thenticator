// Bulk import (auto-detected format) and export for the vault.
// Plain formats: otpauth:// lists, Google Authenticator export URIs, Aegis, 2FAS, Proton
// Authenticator, andOTP, Bitwarden (JSON), Steam maFiles, plain base32 lists.
// Password-protected: Aegis, 2FAS and Proton exports (decrypted first, see encrypted-imports.ts).
// Exports: encrypted backup (backup.ts), plain JSON, otpauth:// list.
import { base32Decode, base32Encode, normalizeSecret } from './base32';
import { fromB64 } from './crypto';
import { decrypt2fas, decryptAegis, decryptProton, is2fasEncrypted, isAegisEncrypted, isProtonEncrypted } from './encrypted-imports';
import { dupKey, makeEntry, type Entry } from './entries';
import { parseMigrationPayload } from './migration';
import type { OtpAlgorithm, OtpType } from './otp';
import { buildOtpauthUri, extractOtpauthUris, parseOtpauthUriSmart } from './uri';

export type ImportFormat =
  | 'otpauth'
  | 'google-authenticator'
  | 'aegis'
  | 'aegis-encrypted'
  | '2fas'
  | '2fas-encrypted'
  | 'proton'
  | 'proton-encrypted'
  | 'andotp'
  | 'bitwarden'
  | 'steam'
  | 'plain'
  | 'unknown';

export const FORMAT_LABELS: Record<ImportFormat, string> = {
  otpauth: 'otpauth:// list',
  'google-authenticator': 'Google Authenticator export',
  aegis: 'Aegis (plain JSON)',
  'aegis-encrypted': 'Aegis (encrypted)',
  '2fas': '2FAS (plain JSON)',
  '2fas-encrypted': '2FAS (encrypted)',
  proton: 'Proton Authenticator (plain JSON)',
  'proton-encrypted': 'Proton Authenticator (encrypted)',
  andotp: 'andOTP (plain JSON)',
  bitwarden: 'Bitwarden (JSON)',
  steam: 'Steam maFile',
  plain: 'Plain base32 list',
  unknown: 'Unknown',
};

export interface ImportResult {
  entries: Entry[];
  format: ImportFormat;
  failed: number;
  duplicateIds: Set<string>; // entries skipped because they already exist in the vault
}

type Parsed = { entries: Entry[]; failed: number };

const ALGO_BY_CODE: Record<number, OtpAlgorithm> = { 1: 'SHA1', 2: 'SHA256', 3: 'SHA512' };

export function isEncryptedFormat(format: ImportFormat): boolean {
  return format === 'aegis-encrypted' || format === '2fas-encrypted' || format === 'proton-encrypted';
}

function splitIssuerName(raw: string): { issuer: string; label: string } {
  const colon = raw.indexOf(':');
  if (colon > 0) {
    return { issuer: raw.slice(0, colon).trim(), label: raw.slice(colon + 1).trim() };
  }
  return { issuer: '', label: raw.trim() };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function detectFormat(text: string): ImportFormat {
  const trimmed = text.trim();
  if (!trimmed) return 'unknown';
  if (/otpauth-migration:\/\//i.test(trimmed)) return 'google-authenticator';
  if (extractOtpauthUris(trimmed).length > 0) return 'otpauth';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const json = safeJson(trimmed) as Record<string, unknown> | unknown[] | undefined;
    if (Array.isArray(json)) {
      if (json.length > 0 && json.every((x) => x && typeof x === 'object' && typeof (x as { secret?: unknown }).secret === 'string')) {
        return 'andotp';
      }
    } else if (json && typeof json === 'object') {
      if (isAegisEncrypted(json)) return 'aegis-encrypted';
      if (json.db && typeof json.db === 'object' && Array.isArray((json.db as { entries?: unknown[] }).entries)) return 'aegis';
      if (is2fasEncrypted(json)) return '2fas-encrypted';
      if (Array.isArray(json.services)) return '2fas';
      if (isProtonEncrypted(json)) return 'proton-encrypted';
      if (Array.isArray(json.entries) && (json.entries as { content?: { uri?: unknown } }[]).some((e) => typeof e?.content?.uri === 'string')) {
        return 'proton';
      }
      if (Array.isArray(json.items) && (json.items as { login?: unknown }[]).some((i) => i && typeof i === 'object' && 'login' in i)) {
        return 'bitwarden';
      }
      if (typeof json.shared_secret === 'string') return 'steam';
      if (json.accounts && typeof json.accounts === 'object') return 'steam';
    }
  }
  // plain base32 lines? At least one line must look like a real secret
  // (long + contains a 2-7 digit); weaker lines are skipped during import.
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 0 && lines.every((l) => /^[A-Za-z2-7=\s-]+$/.test(l)) && lines.some(looksLikeBase32)) {
    return 'plain';
  }
  return 'unknown';
}

function looksLikeBase32(candidate: string): boolean {
  const normalized = candidate.toUpperCase().replace(/[\s\-_=]/g, '');
  return normalized.length >= 8 && /[2-7]/.test(normalized);
}

function entryFromParams(p: {
  type: OtpType;
  issuer: string;
  label: string;
  secret: string;
  algorithm?: OtpAlgorithm;
  digits?: number;
  period?: number;
  counter?: number;
  note?: string;
  group?: string;
  favorite?: boolean;
}): Entry | null {
  try {
    const secret = normalizeSecret(p.secret);
    base32Decode(secret);
    return makeEntry({
      type: p.type,
      issuer: p.issuer,
      label: p.label,
      secret,
      algorithm: p.algorithm ?? 'SHA1',
      digits: p.type === 'steam' ? 5 : p.digits ?? 6,
      period: p.period ?? 30,
      counter: p.counter,
      note: p.note,
      group: p.group,
      favorite: p.favorite,
    });
  } catch {
    return null;
  }
}

function collect(items: Iterable<() => Entry | null>): Parsed {
  const entries: Entry[] = [];
  let failed = 0;
  for (const make of items) {
    let entry: Entry | null = null;
    try {
      entry = make();
    } catch {
      entry = null;
    }
    if (entry) entries.push(entry);
    else failed++;
  }
  return { entries, failed };
}

function parseAlgo(raw: unknown): OtpAlgorithm {
  const v = String(raw ?? 'SHA1').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return v === 'SHA256' ? 'SHA256' : v === 'SHA512' ? 'SHA512' : 'SHA1';
}

function otpType(raw: unknown): OtpType {
  const v = String(raw ?? 'totp').toLowerCase();
  return v === 'hotp' ? 'hotp' : v === 'steam' ? 'steam' : 'totp';
}

function importOtpauthList(text: string): Parsed {
  return collect(
    extractOtpauthUris(text).map((uri) => () => {
      const p = parseOtpauthUriSmart(uri);
      return entryFromParams(p);
    }),
  );
}

function importGoogleAuthenticator(text: string): Parsed {
  const out: Parsed = { entries: [], failed: 0 };
  for (const uri of text.split(/[\r\n]+/)) {
    const match = uri.trim().match(/^otpauth-migration:\/\/offline\?data=([^&\s]+)/i);
    if (!match?.[1]) continue;
    let payload;
    try {
      payload = parseMigrationPayload(decodeURIComponent(match[1]));
    } catch {
      out.failed++;
      continue;
    }
    const res = collect(
      payload.map((otp) => () => {
        if (!otp.secret.length) return null;
        const { issuer, label } = splitIssuerName(otp.name);
        return entryFromParams({
          type: otp.type === 1 ? 'hotp' : 'totp',
          issuer: otp.issuer || issuer,
          label,
          secret: base32Encode(otp.secret),
          algorithm: ALGO_BY_CODE[otp.algorithm] ?? 'SHA1',
          digits: otp.digits === 2 ? 8 : 6,
          period: 30,
          counter: otp.counter,
        });
      }),
    );
    out.entries.push(...res.entries);
    out.failed += res.failed;
  }
  return out;
}

interface AegisEntry {
  type?: string;
  name?: string;
  issuer?: string;
  note?: string;
  favorite?: boolean;
  groups?: string[];
  info?: { secret?: string; algo?: string; digits?: number | string; period?: number | string; counter?: number | string };
}

function importAegis(text: string): Parsed {
  const json = JSON.parse(text) as { db?: { entries?: AegisEntry[]; groups?: { uuid: string; name: string }[] } };
  const groups = new Map((json.db?.groups ?? []).map((g) => [g.uuid, g.name]));
  return collect(
    (json.db?.entries ?? []).map((item) => () =>
      entryFromParams({
        type: otpType(item.type),
        issuer: item.issuer ?? '',
        label: item.name ?? '',
        secret: item.info?.secret ?? '',
        algorithm: parseAlgo(item.info?.algo),
        digits: Number(item.info?.digits ?? 6) || 6,
        period: Number(item.info?.period ?? 30) || 30,
        counter: item.info?.counter !== undefined ? Number(item.info.counter) : undefined,
        note: item.note,
        favorite: item.favorite,
        group: item.groups?.map((g) => groups.get(g)).find(Boolean),
      }),
    ),
  );
}

interface TwoFasService {
  name?: string;
  secret?: string;
  groupId?: string;
  otp?: {
    account?: string;
    label?: string;
    issuer?: string;
    tokenType?: string;
    digits?: number | string;
    period?: number | string;
    algorithm?: string;
    counter?: number | string;
  };
}

function import2Fas(text: string): Parsed {
  const json = JSON.parse(text) as { services?: TwoFasService[]; groups?: { id: string; name: string }[] };
  const groups = new Map((json.groups ?? []).map((g) => [g.id, g.name]));
  return collect(
    (json.services ?? []).map((svc) => () => {
      const otp = svc.otp ?? {};
      return entryFromParams({
        type: otpType(otp.tokenType),
        issuer: svc.name || otp.issuer || '',
        label: otp.account || otp.label || '',
        secret: svc.secret ?? '',
        algorithm: parseAlgo(otp.algorithm),
        digits: Number(otp.digits ?? 6) || 6,
        period: Number(otp.period ?? 30) || 30,
        counter: otp.counter !== undefined ? Number(otp.counter) : undefined,
        group: svc.groupId ? groups.get(svc.groupId) : undefined,
      });
    }),
  );
}

function importProton(text: string): Parsed {
  const json = JSON.parse(text) as { entries?: { content?: { uri?: string; name?: string }; note?: string | null }[] };
  return collect(
    (json.entries ?? []).map((e) => () => {
      const uri = e.content?.uri;
      if (!uri) return null;
      const p = parseOtpauthUriSmart(uri);
      return entryFromParams({ ...p, label: e.content?.name || p.label, note: e.note ?? undefined });
    }),
  );
}

interface BitwardenItem {
  name?: string;
  login?: { username?: string | null; totp?: string | null };
}

function importBitwarden(text: string): Parsed {
  const json = JSON.parse(text) as { items?: BitwardenItem[] };
  const items = (json.items ?? []).filter((i) => i.login?.totp);
  return collect(
    items.map((item) => () => {
      const totp = item.login!.totp!.trim();
      if (/^(otpauth|steam):\/\//i.test(totp)) {
        const p = parseOtpauthUriSmart(totp);
        return entryFromParams({ ...p, issuer: p.issuer || item.name || '', label: p.label || item.login?.username || '' });
      }
      return entryFromParams({ type: 'totp', issuer: item.name ?? '', label: item.login?.username ?? '', secret: totp });
    }),
  );
}

interface AndOtpEntry {
  secret: string;
  issuer?: string;
  label?: string;
  digits?: number;
  type?: string;
  algorithm?: string;
  period?: number;
  counter?: number;
  tags?: string[];
}

function importAndOtp(text: string): Parsed {
  const arr = JSON.parse(text) as AndOtpEntry[];
  return collect(
    arr.map((e) => () => {
      let issuer = e.issuer ?? '';
      let label = e.label ?? '';
      if (!issuer && label.includes(' - ')) {
        const [i, ...rest] = label.split(' - ');
        issuer = i!.trim();
        label = rest.join(' - ').trim();
      }
      return entryFromParams({
        type: otpType(e.type),
        issuer,
        label,
        secret: e.secret,
        algorithm: parseAlgo(e.algorithm),
        digits: e.digits,
        period: e.period,
        counter: e.counter,
        group: e.tags?.[0],
      });
    }),
  );
}

function importSteam(text: string): Parsed {
  const json = JSON.parse(text) as Record<string, unknown>;
  const accounts = (json.accounts && typeof json.accounts === 'object' ? Object.values(json.accounts as object) : [json]) as {
    shared_secret?: string;
    account_name?: string;
  }[];
  return collect(
    accounts.map((a) => () => {
      if (!a.shared_secret) return null;
      return entryFromParams({
        type: 'steam',
        issuer: 'Steam',
        label: a.account_name ?? '',
        secret: base32Encode(fromB64(a.shared_secret)),
      });
    }),
  );
}

function importPlain(text: string): Parsed {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return collect(
    lines.map((secret) => () => (looksLikeBase32(secret) ? entryFromParams({ type: 'totp', issuer: '', label: '', secret }) : null)),
  );
}

/** Decrypts a password-protected export and returns plaintext text + its (now plain) format. */
export async function decryptImport(
  text: string,
  format: ImportFormat,
  password: string,
): Promise<{ text: string; format: ImportFormat }> {
  switch (format) {
    case 'aegis-encrypted':
      return { text: await decryptAegis(text, password), format: 'aegis' };
    case '2fas-encrypted':
      return { text: await decrypt2fas(text, password), format: '2fas' };
    case 'proton-encrypted':
      return { text: await decryptProton(text, password), format: 'proton' };
    default:
      throw new Error('This format is not encrypted');
  }
}

export function importEntries(text: string, existing: Entry[], forceFormat?: ImportFormat): ImportResult {
  const format = forceFormat ?? detectFormat(text);
  let parsed: Parsed;
  try {
    switch (format) {
      case 'otpauth':
        parsed = importOtpauthList(text);
        break;
      case 'google-authenticator':
        parsed = importGoogleAuthenticator(text);
        break;
      case 'aegis':
        parsed = importAegis(text);
        break;
      case '2fas':
        parsed = import2Fas(text);
        break;
      case 'proton':
        parsed = importProton(text);
        break;
      case 'bitwarden':
        parsed = importBitwarden(text);
        break;
      case 'andotp':
        parsed = importAndOtp(text);
        break;
      case 'steam':
        parsed = importSteam(text);
        break;
      case 'plain':
        parsed = importPlain(text);
        break;
      default:
        return { entries: [], format, failed: 0, duplicateIds: new Set() };
    }
  } catch {
    return { entries: [], format, failed: 1, duplicateIds: new Set() };
  }

  // Skip entries whose secret already exists (same issuer+label wins as exact dup).
  const existingKeys = new Set(existing.filter((e) => !e.deletedAt).map((e) => dupKey(e)));
  const entries: Entry[] = [];
  const duplicateIds = new Set<string>();
  let order = existing.reduce((max, e) => Math.max(max, e.order), 0);
  for (const entry of parsed.entries) {
    const key = dupKey(entry);
    if (existingKeys.has(key)) {
      duplicateIds.add(entry.id);
      continue;
    }
    existingKeys.add(key);
    entry.order = ++order;
    entries.push(entry);
  }
  return { entries, format, failed: parsed.failed, duplicateIds };
}

export { dupKey };

// ---- exports ----

export function exportPlainJson(entries: Entry[]): string {
  return JSON.stringify(
    { app: '2thenticator', version: 1, exportedAt: new Date().toISOString(), entries },
    null,
    2,
  );
}

export function exportOtpauthList(entries: Entry[]): string {
  return entries.map(buildOtpauthUri).join('\n');
}

export interface ExportStats {
  total: number;
  byType: Record<string, number>;
}

export function exportStats(entries: Entry[]): ExportStats {
  const byType: Record<string, number> = {};
  for (const e of entries) byType[e.type] = (byType[e.type] ?? 0) + 1;
  return { total: entries.length, byType };
}
