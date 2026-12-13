import { describe, expect, it } from 'vitest';
import { parseMigrationPayload } from '../src/core/migration';
import { detectFormat, exportOtpauthList, importEntries } from '../src/core/importers';
import { makeEntry } from '../src/core/entries';

// ---- tiny protobuf encoder for fixtures ----
function varint(n: number): number[] {
  const out: number[] = [];
  let v = n;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v) byte |= 0x80;
    out.push(byte);
  } while (v);
  return out;
}
function lenField(field: number, bytes: number[]): number[] {
  return [...varint((field << 3) | 2), ...varint(bytes.length), ...bytes];
}
function varintField(field: number, value: number): number[] {
  return [...varint((field << 3) | 0), ...varint(value)];
}
function str(s: string): number[] {
  return [...new TextEncoder().encode(s)];
}

const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function bytesToB32(bytes: number[] | Uint8Array): string {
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

function buildMigrationUri(entries: Array<{
  secret: number[];
  name: string;
  issuer?: string;
  algorithm?: number;
  digits?: number;
  type?: number;
  counter?: number;
}>): string {
  const payloads = entries.map((e) => {
    let p: number[] = [];
    p = [...p, ...lenField(1, e.secret)];
    p = [...p, ...lenField(2, str(e.name))];
    if (e.issuer) p = [...p, ...lenField(3, str(e.issuer))];
    if (e.algorithm) p = [...p, ...varintField(4, e.algorithm)];
    if (e.digits) p = [...p, ...varintField(5, e.digits)];
    if (e.type) p = [...p, ...varintField(6, e.type)];
    if (e.counter) p = [...p, ...varintField(7, e.counter)];
    return p;
  });
  let root: number[] = [];
  for (const p of payloads) root = [...root, ...lenField(1, p)];
  const b64 = btoa(String.fromCharCode(...root));
  return `otpauth-migration://offline?data=${encodeURIComponent(b64)}`;
}

describe('Google Authenticator migration', () => {
  it('parses a hand-built payload with two entries', () => {
    const secretBytes = Array.from({ length: 20 }, (_, i) => (i * 7 + 3) & 0xff);
    const uri = buildMigrationUri([
      { secret: secretBytes, name: 'GitHub:octo@example.com', issuer: 'GitHub', algorithm: 1, digits: 1, type: 2 },
      { secret: [1, 2, 3, 4], name: 'Legacy', type: 1, counter: 5 },
    ]);
    const payload = parseMigrationPayload(decodeURIComponent(uri.split('data=')[1]!));
    expect(payload).toHaveLength(2);
    expect(payload[0]!.name).toBe('GitHub:octo@example.com');
    expect(payload[0]!.issuer).toBe('GitHub');
    expect(payload[0]!.algorithm).toBe(1);
    expect(payload[0]!.digits).toBe(1);
    expect(payload[0]!.type).toBe(2);
    expect(bytesToB32(payload[0]!.secret)).toBe(bytesToB32(secretBytes));
    expect(payload[1]!.type).toBe(1);
    expect(payload[1]!.counter).toBe(5);
  });

  it('imports through importEntries', () => {
    const uri = buildMigrationUri([
      { secret: [9, 8, 7, 6, 5, 4, 3, 2, 1], name: 'Cloudflare:me@x.com', issuer: 'Cloudflare', type: 2 },
    ]);
    const res = importEntries(uri, []);
    expect(res.format).toBe('google-authenticator');
    expect(res.entries).toHaveLength(1);
    expect(res.entries[0]!.issuer).toBe('Cloudflare');
    expect(res.entries[0]!.type).toBe('totp');
    expect(res.entries[0]!.secret).toBe(bytesToB32([9, 8, 7, 6, 5, 4, 3, 2, 1]));
  });
});

describe('importers', () => {
  it('detects formats', () => {
    expect(detectFormat('otpauth://totp/x?secret=ABCDEF234567ABCDEF234567')).toBe('otpauth');
    expect(detectFormat('otpauth-migration://offline?data=abc')).toBe('google-authenticator');
    expect(detectFormat('{"db":{"entries":[]}}')).toBe('aegis');
    expect(detectFormat('{"services":[]}')).toBe('2fas');
    expect(detectFormat('JBSWY3DPEHPK3PXP\nGEZDGNBVGY3TQOJQ')).toBe('plain');
    expect(detectFormat('nonsense')).toBe('unknown');
  });

  it('imports an otpauth list', () => {
    const text = [
      'otpauth://totp/GitHub:octo@x.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub',
      'otpauth://hotp/Legacy:main?secret=GEZDGNBVGY3TQOJQ&counter=3',
    ].join('\n');
    const res = importEntries(text, []);
    expect(res.entries).toHaveLength(2);
    expect(res.entries[1]).toMatchObject({ type: 'hotp', counter: 3, issuer: 'Legacy' });
  });

  it('imports Aegis JSON', () => {
    const json = JSON.stringify({
      db: {
        entries: [
          { type: 'totp', name: 'me@example.com', issuer: 'Amazon', info: { secret: 'JBSWY3DPEHPK3PXP', algo: 'SHA1', digits: 6, period: 30 } },
          { type: 'hotp', name: 'legacy', issuer: '', info: { secret: 'GEZDGNBVGY3TQOJQ', algo: 'SHA256', counter: 2 } },
        ],
      },
    });
    const res = importEntries(json, []);
    expect(res.format).toBe('aegis');
    expect(res.entries).toHaveLength(2);
    expect(res.entries[0]).toMatchObject({ issuer: 'Amazon', type: 'totp' });
    expect(res.entries[1]).toMatchObject({ type: 'hotp', algorithm: 'SHA256', counter: 2 });
  });

  it('imports 2FAS JSON', () => {
    const json = JSON.stringify({
      services: [
        {
          name: 'Cloudflare',
          secret: 'JBSWY3DPEHPK3PXP',
          otp: { account: 'me@x.com', issuer: 'Cloudflare', tokenType: 'TOTP', digits: 6, period: 30, algorithm: 'SHA1' },
        },
      ],
    });
    const res = importEntries(json, []);
    expect(res.format).toBe('2fas');
    expect(res.entries[0]).toMatchObject({ issuer: 'Cloudflare', label: 'me@x.com', type: 'totp' });
  });

  it('imports plain base32 lines and skips junk', () => {
    const res = importEntries('JBSWY3DPEHPK3PXP\nthis is not a secret\nGEZDGNBVGY3TQOJQ', []);
    expect(res.format).toBe('plain');
    expect(res.entries).toHaveLength(2);
    expect(res.failed).toBe(1);
  });

  it('dedupes against existing entries', () => {
    const text = 'otpauth://totp/GitHub:octo@x.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub';
    const existing = [makeEntry({ issuer: 'GitHub', label: 'octo@x.com', secret: 'JBSWY3DPEHPK3PXP' })];
    const res = importEntries(text, existing);
    expect(res.entries).toHaveLength(0);
    expect(res.duplicateIds.size).toBe(1);
  });

  it('exports back to an otpauth list', () => {
    const e = makeEntry({ issuer: 'GitHub', label: 'octo', secret: 'JBSWY3DPEHPK3PXP', digits: 8, period: 60, algorithm: 'SHA512' });
    const uri = exportOtpauthList([e]);
    expect(uri).toContain('algorithm=SHA512');
    expect(uri).toContain('digits=8');
    expect(uri).toContain('period=60');
    expect(uri.startsWith('otpauth://totp/GitHub%3Aocto')).toBe(true);
  });
});
