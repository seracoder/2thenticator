import { describe, expect, it } from 'vitest';
import { domainMatches, hostFromUrl, issuerMatchesHost, matchSite, normalizeDomain } from '../src/core/domain';

describe('domain helpers', () => {
  it('normalizes user input', () => {
    expect(normalizeDomain('https://www.GitHub.com:443/login?x=1')).toBe('github.com');
    expect(normalizeDomain('github.com')).toBe('github.com');
    expect(normalizeDomain('not a domain')).toBe('');
    expect(normalizeDomain('localhost')).toBe('');
  });

  it('extracts hosts only from http(s) URLs', () => {
    expect(hostFromUrl('https://accounts.google.com/signin')).toBe('accounts.google.com');
    expect(hostFromUrl('chrome://extensions')).toBeNull();
    expect(hostFromUrl('file:///tmp/x.html')).toBeNull();
    expect(hostFromUrl(undefined)).toBeNull();
  });

  it('matches the domain and its subdomains, but not look-alikes', () => {
    expect(domainMatches('github.com', 'github.com')).toBe(true);
    expect(domainMatches('github.com', 'gist.github.com')).toBe(true);
    expect(domainMatches('github.com', 'www.github.com')).toBe(true);
    expect(domainMatches('github.com', 'github.com.evil.example')).toBe(false);
    expect(domainMatches('github.com', 'notgithub.com')).toBe(false);
    expect(domainMatches('github.com', 'github.co')).toBe(false);
  });

  it('matches issuer names to hostnames loosely, ignoring generic labels', () => {
    expect(issuerMatchesHost('GitHub', 'github.com')).toBe(true);
    expect(issuerMatchesHost('Google', 'accounts.google.com')).toBe(true);
    expect(issuerMatchesHost('Amazon Web Services', 'aws.amazon.com')).toBe(true);
    expect(issuerMatchesHost('GitHub', 'accounts.example.com')).toBe(false);
    expect(issuerMatchesHost('ab', 'ab.example.com')).toBe(false); // too short to trust
  });

  it('classifies a page for an entry', () => {
    expect(matchSite({ domain: 'github.com', issuer: 'GH' }, 'github.com')).toBe('domain');
    expect(matchSite({ domain: 'github.com', issuer: 'GH' }, 'github.com.evil.example')).toBe('mismatch');
    expect(matchSite({ issuer: 'mega.nz' }, 'evil.example')).toBe('mismatch'); // domain-looking issuer counts
    expect(matchSite({ issuer: 'GitHub' }, 'github.com')).toBe('name');
    expect(matchSite({ issuer: 'GitHub' }, 'unrelated.example')).toBe('unknown'); // never blocks without a known domain
    expect(matchSite({ domain: 'github.com', issuer: 'x' }, null)).toBe('unknown');
  });
});
