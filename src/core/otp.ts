// RFC 4226 (HOTP) + RFC 6238 (TOTP) + Steam Guard, on top of WebCrypto only.
import { base32Decode } from './base32';

export type OtpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';
export type OtpType = 'totp' | 'hotp' | 'steam';

const STEAM_ALPHABET = '23456789BCDFGHJKMNPQRTVWXY';

async function hmac(secretBytes: Uint8Array, algorithm: OtpAlgorithm, message: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes as BufferSource,
    { name: 'HMAC', hash: `SHA-${algorithm.slice(3)}` as 'SHA-1' | 'SHA-256' | 'SHA-512' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, message as BufferSource));
}

/** Dynamic truncation per RFC 4226, returns the 31-bit integer. */
function truncate(mac: Uint8Array): number {
  const off = mac[mac.length - 1]! & 0x0f;
  return (
    ((mac[off]! & 0x7f) << 24) | (mac[off + 1]! << 16) | (mac[off + 2]! << 8) | mac[off + 3]!
  ) >>> 0;
}

export async function generateHotp(
  secret: Uint8Array,
  counter: number,
  digits = 6,
  algorithm: OtpAlgorithm = 'SHA1',
): Promise<string> {
  const message = new Uint8Array(8);
  new DataView(message.buffer).setBigUint64(0, BigInt(counter));
  const mac = await hmac(secret, algorithm, message);
  return (truncate(mac) % 10 ** digits).toString().padStart(digits, '0');
}

export async function generateTotp(
  secret: Uint8Array,
  timeMs: number,
  { digits = 6, period = 30, algorithm = 'SHA1' as OtpAlgorithm } = {},
): Promise<string> {
  const counter = Math.floor(timeMs / 1000 / period);
  return generateHotp(secret, counter, digits, algorithm);
}

/** Steam Guard: 5 chars from a 5-char alphabet, derived from the full truncated value. */
export async function generateSteam(
  secret: Uint8Array,
  timeMs: number,
  { period = 30 } = {},
): Promise<string> {
  const counter = Math.floor(timeMs / 1000 / period);
  const message = new Uint8Array(8);
  new DataView(message.buffer).setBigUint64(0, BigInt(counter));
  const mac = await hmac(secret, 'SHA1', message);
  let value = truncate(mac);
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += STEAM_ALPHABET[value % STEAM_ALPHABET.length];
    value = Math.floor(value / STEAM_ALPHABET.length);
  }
  return code;
}

export interface CodeResult {
  code: string;
  /** Seconds remaining until this code rotates. */
  expiresAt: number;
  nextCode: string;
}

export async function generateEntryCode(
  entry: { type: OtpType; secret: string; digits?: number; period?: number; algorithm?: OtpAlgorithm; counter?: number },
  timeMs: number,
): Promise<CodeResult> {
  const secretBytes = base32Decode(entry.secret);
  const period = entry.period ?? 30;
  const expiresAt = (Math.floor(timeMs / 1000 / period) + 1) * period * 1000;

  if (entry.type === 'hotp') {
    const code = await generateHotp(secretBytes, entry.counter ?? 0, entry.digits ?? 6, entry.algorithm);
    return { code, expiresAt: Infinity, nextCode: code };
  }
  if (entry.type === 'steam') {
    return {
      code: await generateSteam(secretBytes, timeMs),
      expiresAt,
      nextCode: await generateSteam(secretBytes, expiresAt),
    };
  }
  const opts = { digits: entry.digits ?? 6, period, algorithm: entry.algorithm ?? 'SHA1' };
  return {
    code: await generateTotp(secretBytes, timeMs, opts),
    expiresAt,
    nextCode: await generateTotp(secretBytes, expiresAt, opts),
  };
}

/** "123 456" / "1234 567" / "1234 5678" grouping for display. */
export function groupCode(code: string): string {
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  if (code.length === 7) return `${code.slice(0, 4)} ${code.slice(4)}`;
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  if (code.length === 5) return code; // steam
  return code;
}
