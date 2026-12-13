import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, normalizeSecret } from '../src/core/base32';

// RFC 4648 test vectors
describe('base32', () => {
  it.each([
    ['', ''],
    ['f', 'MY======'],
    ['fo', 'MZXQ===='],
    ['foo', 'MZXW6==='],
    ['foob', 'MZXW6YQ='],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI======'],
  ])('encodes %s', (raw, expected) => {
    expect(base32Encode(new TextEncoder().encode(raw)).replace(/=+$/, '')).toBe(expected.replace(/=+$/, ''));
  });

  it('round-trips', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(64));
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
  });

  it('is tolerant of lowercase, spaces, dashes and padding', () => {
    expect(base32Decode('jbsw y3dp-ehpk=3pxp')).toEqual(base32Decode('JBSWY3DPEHPK3PXP'));
  });

  it('rejects invalid input', () => {
    expect(() => base32Decode('abc1')).toThrow(); // 1 is not in the alphabet
    expect(() => base32Decode('')).toThrow();
  });

  it('normalizes secrets', () => {
    expect(normalizeSecret(' jbsw y3dp ')).toBe('JBSWY3DP');
    expect(normalizeSecret('jbsw-y3dp-ehpk-3pxp')).toBe('JBSWY3DPEHPK3PXP');
    expect(() => normalizeSecret('not!base32')).toThrow();
  });
});
