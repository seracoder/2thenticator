import { describe, expect, it } from 'vitest';
import { buildOtpauthUri, extractOtpauthUris, parseOtpauthUriSmart } from '../src/core/uri';

describe('parseOtpauthUri', () => {
  it('parses a Google-style TOTP URI', () => {
    const p = parseOtpauthUriSmart(
      'otpauth://totp/Google:eric%40gmail.com?secret=JBSWY3DPEHPK3PXP&issuer=Google&algorithm=SHA1&digits=6&period=30',
    );
    expect(p).toMatchObject({
      type: 'totp',
      issuer: 'Google',
      label: 'eric@gmail.com',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });
  });

  it('falls back to the label prefix when issuer param is missing', () => {
    const p = parseOtpauthUriSmart('otpauth://totp/Cloudflare:me@x.com?secret=JBSWY3DPEHPK3PXP');
    expect(p.issuer).toBe('Cloudflare');
    expect(p.label).toBe('me@x.com');
  });

  it('parses HOTP with counter', () => {
    const p = parseOtpauthUriSmart('otpauth://hotp/Counter:one?secret=JBSWY3DPEHPK3PXP&counter=7');
    expect(p.type).toBe('hotp');
    expect(p.counter).toBe(7);
  });

  it('defaults parameters sensibly', () => {
    const p = parseOtpauthUriSmart('otpauth://totp/ACME?secret=JBSWY3DPEHPK3PXP');
    expect(p.algorithm).toBe('SHA1');
    expect(p.digits).toBe(6);
    expect(p.period).toBe(30);
  });

  it('marks Steam as the steam type', () => {
    const p = parseOtpauthUriSmart('otpauth://totp/Steam:steamguard?secret=JBSWY3DPEHPK3PXP&issuer=Steam');
    expect(p.type).toBe('steam');
  });

  it('rejects garbage', () => {
    expect(() => parseOtpauthUriSmart('https://example.com')).toThrow(/otpauth/);
    expect(() => parseOtpauthUriSmart('otpauth://totp/x?secret=!!')).toThrow();
    expect(() => parseOtpauthUriSmart('otpauth://yubi/x?secret=ABC')).toThrow();
  });
});

describe('buildOtpauthUri', () => {
  it('round-trips with the parser', () => {
    const original = parseOtpauthUriSmart(
      'otpauth://totp/GitHub:octocat?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&algorithm=SHA256&digits=8&period=60',
    );
    const rebuilt = parseOtpauthUriSmart(buildOtpauthUri(original));
    expect(rebuilt).toMatchObject({
      type: 'totp',
      issuer: 'GitHub',
      label: 'octocat',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA256',
      digits: 8,
      period: 60,
    });
  });

  it('serializes steam back as a totp URI with the Steam issuer', () => {
    const steam = parseOtpauthUriSmart('otpauth://totp/Steam:sg?secret=JBSWY3DPEHPK3PXP&issuer=Steam');
    const uri = buildOtpauthUri(steam);
    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain('issuer=Steam');
  });
});

describe('extractOtpauthUris', () => {
  it('pulls URIs from noisy text', () => {
    const text = 'junk line\notpauth://totp/A?secret=JBSWY3DPEHPK3PXP\n\nmore junk\notpauth://totp/B?secret=GEZDGNBVGY3TQOJQ';
    expect(extractOtpauthUris(text)).toHaveLength(2);
  });
});
