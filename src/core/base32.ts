// RFC 4648 base32 (A-Z, 2-7), tolerant of padding, spaces, dashes and lowercase.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Decode(input: string): Uint8Array {
  const clean = input.toUpperCase().replace(/[\s\-_=]/g, '');
  if (!clean.length) throw new Error('Empty base32 secret');
  if (!/^[A-Z2-7]+$/.test(clean)) throw new Error('Invalid base32 characters');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Normalizes a user-typed or otpauth-provided secret: uppercase, strip separators, validate. */
export function normalizeSecret(raw: string): string {
  const clean = raw.toUpperCase().replace(/[\s\-_]/g, '');
  if (!/^[A-Z2-7]+=*$/.test(clean)) throw new Error('Secret must be base32 (A-Z, 2-7)');
  return clean.replace(/=+$/, '');
}
