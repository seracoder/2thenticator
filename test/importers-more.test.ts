import { describe, expect, it } from 'vitest';
import { FORMAT_LABELS, detectFormat, importEntries, isEncryptedFormat } from '../src/core/importers';
import { parseMigrationMeta } from '../src/core/migration';
import { classifyQrPayload, parseOtpauthUriSmart } from '../src/core/uri';
import { makeEntry } from '../src/core/entries';
import { fromB64 } from '../src/core/crypto';
import { base32Encode } from '../src/core/base32';

describe('more import formats', () => {
  it('Bitwarden JSON: otpauth URIs, steam:// and raw secrets; items without TOTP are skipped', () => {
    const json = JSON.stringify({
      items: [
        { name: 'GitHub', login: { username: 'octo', totp: 'otpauth://totp/GitHub:octo?secret=JBSWY3DPEHPK3PXP&issuer=GitHub' } },
        { name: 'Steam', login: { username: 'gabe', totp: 'steam://GEZDGNBVGY3TQOJQ' } },
        { name: 'Raw', login: { username: 'raw@x.com', totp: 'JBSWY3DPEHPK3PXQ' } },
        { name: 'No 2FA', login: { username: 'x', totp: null } },
        { name: 'Secure note' },
      ],
    });
    expect(detectFormat(json)).toBe('bitwarden');
    const res = importEntries(json, []);
    expect(res.entries.map((e) => `${e.type}:${e.issuer}/${e.label}`)).toEqual(['totp:GitHub/octo', 'steam:Steam/gabe', 'totp:Raw/raw@x.com']);
  });

  it('andOTP plain JSON (including the "Issuer - label" legacy form)', () => {
    const json = JSON.stringify([
      { secret: 'JBSWY3DPEHPK3PXP', issuer: 'Dropbox', label: 'me@x.com', digits: 6, type: 'TOTP', algorithm: 'SHA1', period: 30, tags: ['Cloud'] },
      { secret: 'GEZDGNBVGY3TQOJQ', label: 'Mega - old@x.com', digits: 8, type: 'TOTP', algorithm: 'SHA256', period: 60 },
      { secret: 'JBSWY3DPEHPK3PXP', issuer: 'Legacy', label: 'hotp', digits: 6, type: 'HOTP', algorithm: 'SHA1', counter: 9 },
    ]);
    expect(detectFormat(json)).toBe('andotp');
    const res = importEntries(json, []);
    expect(res.entries[0]).toMatchObject({ issuer: 'Dropbox', group: 'Cloud' });
    expect(res.entries[1]).toMatchObject({ issuer: 'Mega', label: 'old@x.com', digits: 8, period: 60, algorithm: 'SHA256' });
    expect(res.entries[2]).toMatchObject({ type: 'hotp', counter: 9 });
  });

  it('Steam maFile: base64 shared_secret becomes a base32 Steam entry', () => {
    const shared = btoa(String.fromCharCode(...Array.from({ length: 20 }, (_, i) => i * 3 + 1)));
    const json = JSON.stringify({ shared_secret: shared, account_name: 'gaben', identity_secret: 'zzz' });
    expect(detectFormat(json)).toBe('steam');
    const [e] = importEntries(json, []).entries;
    expect(e).toMatchObject({ type: 'steam', issuer: 'Steam', label: 'gaben', digits: 5 });
    expect(e!.secret).toBe(base32Encode(fromB64(shared)));
  });

  it('Proton plain export', () => {
    const json = JSON.stringify({ version: 1, entries: [{ id: 'a', content: { uri: 'otpauth://totp/Acme:me?secret=JBSWY3DPEHPK3PXP&issuer=Acme', name: 'me' }, note: null }] });
    expect(detectFormat(json)).toBe('proton');
    expect(importEntries(json, []).entries[0]).toMatchObject({ issuer: 'Acme', label: 'me' });
  });

  it('2FAS: service name is the issuer, otp.account the label (matches Aegis importer)', () => {
    const json = JSON.stringify({ services: [{ name: 'GitHub', secret: 'JBSWY3DPEHPK3PXP', otp: { account: 'octo', issuer: 'Other' } }] });
    expect(importEntries(json, []).entries[0]).toMatchObject({ issuer: 'GitHub', label: 'octo' });
  });

  it('flags encrypted formats and labels every format', () => {
    expect(isEncryptedFormat('aegis-encrypted')).toBe(true);
    expect(isEncryptedFormat('aegis')).toBe(false);
    for (const f of ['otpauth', 'aegis-encrypted', 'proton-encrypted', 'bitwarden', 'andotp', 'steam'] as const) expect(FORMAT_LABELS[f]).toBeTruthy();
  });

  it('malformed JSON for a forced format fails safely instead of throwing', () => {
    const res = importEntries('{not json', [], 'aegis');
    expect(res.entries).toHaveLength(0);
    expect(res.failed).toBe(1);
  });

  it('carries notes, groups and favorites through the duplicate filter', () => {
    const existing = [makeEntry({ issuer: 'GitHub', label: 'octo', secret: 'JBSWY3DPEHPK3PXP' })];
    const json = JSON.stringify({
      db: { groups: [], entries: [
        { type: 'totp', name: 'octo', issuer: 'GitHub', info: { secret: 'JBSWY3DPEHPK3PXP' } },
        { type: 'totp', name: 'new', issuer: 'GitLab', note: 'n', info: { secret: 'GEZDGNBVGY3TQOJQ' } },
      ] },
    });
    const res = importEntries(json, existing);
    expect(res.duplicateIds.size).toBe(1);
    expect(res.entries).toHaveLength(1);
    expect(res.entries[0]).toMatchObject({ issuer: 'GitLab', note: 'n' });
  });
});

describe('QR payload handling', () => {
  it('classifies decoded QR text', () => {
    expect(classifyQrPayload('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP')).toBe('otpauth');
    expect(classifyQrPayload('otpauth-migration://offline?data=abc')).toBe('migration');
    expect(classifyQrPayload('steam://JBSWY3DPEHPK3PXP')).toBe('otpauth');
    expect(classifyQrPayload('https://example.com')).toBe('other');
  });

  it('parses steam:// links', () => {
    expect(parseOtpauthUriSmart('steam://JBSWY3DPEHPK3PXP')).toMatchObject({ type: 'steam', issuer: 'Steam', digits: 5, secret: 'JBSWY3DPEHPK3PXP' });
  });

  it('reads Google Authenticator batch info (multi-QR exports)', () => {
    // MigrationPayload fields: 2 = version, 3 = batch_size, 4 = batch_index, 5 = batch_id
    const payload = Uint8Array.from([0x10, 0x01, 0x18, 0x03, 0x20, 0x01, 0x28, 0x2a]);
    const b64 = btoa(String.fromCharCode(...payload));
    expect(parseMigrationMeta(b64)).toEqual({ version: 1, batchSize: 3, batchIndex: 1, batchId: 42 });
    expect(parseMigrationMeta(btoa('')).batchSize).toBe(1);
  });
});
