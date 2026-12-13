import { describe, expect, it } from 'vitest';
import { findBrandIcon, getBrandBySlug, guessDomain, iconCandidates, letterColor, listBrandIcons, normalizeIssuer, type BrandIcon } from '../src/platform/icons';
import { sanitizeIconOverride } from '../src/core/entries';
import brandData from '../src/core/brand-icons.generated.json';

describe('brand icon lookup', () => {
  it('has a healthy bundled set', () => {
    const icons = brandData.icons as Record<string, BrandIcon>;
    const count = Object.keys(icons).length;
    expect(count).toBeGreaterThan(100);
    // every icon must have renderable geometry
    for (const [slug, icon] of Object.entries(icons)) {
      expect(icon.path || icon.paths?.length, `icon ${slug} has no paths`).toBeTruthy();
      expect(icon.hex).toMatch(/^[0-9a-fA-F]{6}$/);
    }
  });

  it.each([
    ['GitHub', 'GitHub'],
    ['github', 'GitHub'],
    ['Git Hub Inc.', 'GitHub'],
    ['Google', 'Google'],
    ['twitter', 'X'],
    ['X (Twitter)', 'X'],
    ['mega.nz', 'MEGA'],
    ['Mega', 'MEGA'],
    ['Proton Mail (Proton AG)', 'Proton Mail'],
    ['AWS', 'Amazon Web Services'],
    ['azure', 'Microsoft'],
    ['Microsoft Azure', 'Microsoft'],
    ['Amazon Web Services', 'Amazon Web Services'],
    ['Amazon', 'Amazon'],
    ['Battle.net', 'Battle.net'],
    ['Blizzard', 'Battle.net'],
  ])('resolves %s', (issuer, expectedTitle) => {
    expect(findBrandIcon(issuer)?.title).toBe(expectedTitle);
  });

  it('returns null for unknown issuers instead of a wrong guess', () => {
    expect(findBrandIcon('Zzzzqqq Unknown Corp')).toBeNull();
  });
});

describe('icon candidates', () => {
  it('bundled brands resolve offline first', () => {
    const c = iconCandidates('GitHub', true);
    expect(c[0]).toMatchObject({ kind: 'brand' });
    expect(c.at(-1)).toMatchObject({ kind: 'letter' });
  });

  it('unknown issuers get network fallbacks only when allowed', () => {
    const offline = iconCandidates('Totally Obscure Ltd', false);
    expect(offline).toHaveLength(1);
    expect(offline[0]).toMatchObject({ kind: 'letter' });

    const online = iconCandidates('Totally Obscure Ltd', true);
    expect(online.map((x) => x.kind)).toEqual(['cdn', 'letter']);
  });

  it('adds favicon steps for domain-looking issuers', () => {
    const c = iconCandidates('some-forge.dev', true);
    const kinds = c.map((x) => x.kind);
    expect(kinds).toContain('favicon');
    const favicon = c.find((x) => x.kind === 'favicon');
    expect(favicon?.kind === 'favicon' && favicon.url).toContain('some-forge.dev');
  });

  it('letter avatars are stable per name', () => {
    expect(letterColor('Alpha')).toBe(letterColor('Alpha'));
    expect(letterColor('Alpha')).not.toBe(letterColor('Beta'));
  });
});

describe('helpers', () => {
  it('normalizes issuers', () => {
    expect(normalizeIssuer('  Proton Mail (AG) ')).toBe('protonmailag');
  });
  it('detects domains', () => {
    expect(guessDomain('mega.nz')).toBe('mega.nz');
    expect(guessDomain('GitHub')).toBeNull();
    expect(guessDomain('https://vault.bitwarden.com/settings')).toBe('vault.bitwarden.com');
  });
});

describe('manual icon overrides', () => {
  it('lists the full bundled set sorted by title', () => {
    const list = listBrandIcons();
    expect(list.length).toBe(Object.keys(brandData.icons).length);
    for (let i = 1; i < list.length; i++) {
      expect(list[i - 1]!.title.localeCompare(list[i]!.title)).toBeLessThanOrEqual(0);
    }
  });

  it('looks brands up by exact slug', () => {
    expect(getBrandBySlug('github')?.title).toBe('GitHub');
    expect(getBrandBySlug('does-not-exist')).toBeNull();
  });

  it('sanitizes overrides: url wins, schemes are validated', () => {
    expect(sanitizeIconOverride('github', 'https://x.com/a.png')).toEqual({ iconUrl: 'https://x.com/a.png' });
    expect(sanitizeIconOverride('github', undefined)).toEqual({ icon: 'github' });
    expect(sanitizeIconOverride('github', 'javascript:alert(1)')).toEqual({ icon: 'github' });
    expect(sanitizeIconOverride(undefined, 'data:image/png;base64,AAA')).toEqual({
      iconUrl: 'data:image/png;base64,AAA',
    });
    expect(sanitizeIconOverride(undefined, 'http://insecure.example/a.png')).toEqual({});
    expect(sanitizeIconOverride(undefined, undefined)).toEqual({});
    expect(sanitizeIconOverride('  steam  ', null)).toEqual({ icon: 'steam' });
  });
});
