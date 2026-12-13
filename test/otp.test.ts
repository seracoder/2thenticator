import { describe, expect, it } from 'vitest';
import { base32Decode } from '../src/core/base32';
import { generateHotp, generateSteam, generateTotp, groupCode } from '../src/core/otp';

const asciiSecret = (s: string) => base32EncodeAscii(new TextEncoder().encode(s));
function base32EncodeAscii(bytes: Uint8Array): string {
  // local minimal encoder to avoid import cycles in fixtures
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += A[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += A[(value << (5 - bits)) & 31];
  return out;
}

describe('TOTP - RFC 6238 appendix B vectors', () => {
  const sha1 = base32Decode(asciiSecret('12345678901234567890'));
  const sha256 = base32Decode(asciiSecret('12345678901234567890123456789012'));
  const sha512 = base32Decode(
    asciiSecret('1234567890123456789012345678901234567890123456789012345678901234'),
  );

  it.each([
    [59, 'SHA1', '94287082'],
    [59, 'SHA256', '46119246'],
    [59, 'SHA512', '90693936'],
    [1111111109, 'SHA1', '07081804'],
    [1111111109, 'SHA256', '68084774'],
    [1111111109, 'SHA512', '25091201'],
    [1111111111, 'SHA1', '14050471'],
    [1111111111, 'SHA256', '67062674'],
    [1111111111, 'SHA512', '99943326'],
    [1234567890, 'SHA1', '89005924'],
    [1234567890, 'SHA256', '91819424'],
    [1234567890, 'SHA512', '93441116'],
    [2000000000, 'SHA1', '69279037'],
    [2000000000, 'SHA256', '90698825'],
    [2000000000, 'SHA512', '38618901'],
    [20000000000, 'SHA1', '65353130'],
    [20000000000, 'SHA256', '77737706'],
    [20000000000, 'SHA512', '47863826'],
  ])('T=%i %s → %s', async (t, algo, expected) => {
    const secret = algo === 'SHA1' ? sha1 : algo === 'SHA256' ? sha256 : sha512;
    const code = await generateTotp(secret, t * 1000, { digits: 8, algorithm: algo as 'SHA1' });
    expect(code).toBe(expected);
  });
});

describe('HOTP - RFC 4226 appendix D vectors', () => {
  const secret = base32Decode(asciiSecret('12345678901234567890'));
  const expected = [
    '755224', '287082', '359152', '969429', '338314',
    '254676', '287922', '162583', '399871', '520489',
  ];
  it.each(expected.map((code, counter) => [counter, code] as const))('counter %i → %s', async (counter, code) => {
    expect(await generateHotp(secret, counter, 6, 'SHA1')).toBe(code);
  });
});

describe('Steam Guard', () => {
  it('produces 5 chars from the steam alphabet', async () => {
    const secret = base32Decode(asciiSecret('12345678901234567890'));
    const code = await generateSteam(secret, 1_700_000_000_000);
    expect(code).toHaveLength(5);
    expect(code).toMatch(/^[23456789BCDFGHJKMNPQRTVWXY]+$/);
    // deterministic for the same time window
    const again = await generateSteam(secret, 1_700_000_000_000 + 5_000);
    expect(again).toBe(code);
  });
});

describe('groupCode', () => {
  it('groups 6/7/8-digit codes', () => {
    expect(groupCode('123456')).toBe('123 456');
    expect(groupCode('1234567')).toBe('1234 567');
    expect(groupCode('12345678')).toBe('1234 5678');
    expect(groupCode('R8T2K')).toBe('R8T2K');
  });
});
