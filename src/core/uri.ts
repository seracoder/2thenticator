// otpauth:// URI parsing/serialization (TOTP & HOTP) with all standard parameters.
import { base32Decode, normalizeSecret } from './base32';
import type { OtpAlgorithm, OtpType } from './otp';

export interface ParsedOtp {
  type: OtpType;
  issuer: string;
  label: string;
  secret: string;
  algorithm: OtpAlgorithm;
  digits: number;
  period: number;
  counter?: number;
}

function parseAlgorithm(value: string | null): OtpAlgorithm {
  const v = (value ?? 'SHA1').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (v === 'SHA1' || v === 'SHA256' || v === 'SHA512') return v;
  throw new Error(`Unsupported algorithm: ${value}`);
}

/**
 * Parses `otpauth://totp/Issuer:account?...` and `otpauth://hotp/...`.
 * Label can be "Issuer:account", "account", or a bare string; the explicit
 * `issuer` parameter always wins over the label prefix.
 */
export function parseOtpauthUri(raw: string): ParsedOtp {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('Not a valid otpauth:// URI');
  }
  if (url.protocol !== 'otpauth:') {
    throw new Error('Not a valid otpauth:// URI');
  }
  const type = url.host.replace(/\/+$/, '').toLowerCase() as OtpType;
  if (type !== 'totp' && type !== 'hotp') throw new Error(`Unsupported OTP type: ${url.host}`);

  const secret = normalizeSecret(url.searchParams.get('secret') ?? '');
  base32Decode(secret); // validate early

  const label = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  let issuer = url.searchParams.get('issuer')?.trim() ?? '';
  let account = label;
  const colon = label.indexOf(':');
  if (colon > 0) {
    const prefix = label.slice(0, colon).trim();
    const rest = label.slice(colon + 1).trim();
    if (prefix && (!issuer || prefix.toLowerCase() === issuer.toLowerCase())) {
      issuer = issuer || prefix;
      account = rest || label;
    }
  }

  const digits = Number(url.searchParams.get('digits') ?? 6);
  const period = Number(url.searchParams.get('period') ?? 30);
  const counter = type === 'hotp' ? Number(url.searchParams.get('counter') ?? 0) : undefined;

  return {
    type,
    issuer,
    label: account,
    secret,
    algorithm: parseAlgorithm(url.searchParams.get('algorithm')),
    digits: [6, 7, 8].includes(digits) ? digits : 6,
    period: Number.isFinite(period) && period >= 1 ? period : 30,
    counter: counter !== undefined && Number.isFinite(counter) ? counter : undefined,
  };
}

/** Like parseOtpauthUri but applies the Steam Guard convention (5-char alphanumeric codes). */
export function parseOtpauthUriSmart(raw: string): ParsedOtp {
  // Proton Authenticator exports Steam as steam://<base32 secret>
  const steam = raw.trim().match(/^steam:\/\/([A-Za-z2-7=\s-]+)$/i);
  if (steam) {
    const secret = normalizeSecret(steam[1]!);
    base32Decode(secret);
    return { type: 'steam', issuer: 'Steam', label: '', secret, algorithm: 'SHA1', digits: 5, period: 30 };
  }
  const parsed = parseOtpauthUri(raw);
  if (parsed.issuer.toLowerCase() === 'steam') parsed.type = 'steam';
  return parsed;
}

export function buildOtpauthUri(entry: {
  type: OtpType;
  issuer: string;
  label: string;
  secret: string;
  algorithm: OtpAlgorithm;
  digits: number;
  period: number;
  counter?: number;
}): string {
  const type = entry.type === 'steam' ? 'totp' : entry.type;
  const issuerLabel = entry.issuer ? `${entry.issuer}:${entry.label || entry.issuer}` : entry.label || 'account';
  const params = new URLSearchParams({ secret: entry.secret });
  if (entry.issuer) params.set('issuer', entry.issuer);
  if (type === 'hotp') params.set('counter', String(entry.counter ?? 0));
  if (entry.algorithm !== 'SHA1') params.set('algorithm', entry.algorithm);
  if (type === 'totp' && entry.period !== 30) params.set('period', String(entry.period));
  if (entry.digits !== 6 && entry.type !== 'steam') params.set('digits', String(entry.digits));
  return `otpauth://${type}/${encodeURIComponent(issuerLabel)}?${params.toString()}`;
}

/** Splits a blob of text into candidate otpauth URIs (one per line, tolerant of junk). */
export function extractOtpauthUris(text: string): string[] {
  return text
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter((line) => /^otpauth:\/\//i.test(line));
}

export type QrPayloadKind = 'otpauth' | 'migration' | 'other';

/** What a decoded QR code contains: a single account, a Google Authenticator export, or neither. */
export function classifyQrPayload(raw: string): QrPayloadKind {
  const t = raw.trim();
  if (/^otpauth-migration:\/\//i.test(t)) return 'migration';
  if (/^(otpauth|steam):\/\//i.test(t)) return 'otpauth';
  return 'other';
}
