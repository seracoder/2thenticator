import { describe, expect, it } from 'vitest';
import { estimateStrength, generatePassphrase, passwordProblem } from '../src/core/strength';
import { WORDLIST } from '../src/core/wordlist';

describe('password strength', () => {
  it('rates common and patterned passwords as weak', () => {
    for (const pw of ['password', 'password123', 'Password1!', 'qwertyuiop', '1234567890', 'aaaaaaaaaaaa', 'abcdefghij', 'letmein2024', 'e2e-master-password', 'correct horse battery staple', 'The quick brown fox']) {
      expect(estimateStrength(pw).score, pw).toBeLessThan(2);
    }
  });

  it('rates passphrases and random strings as acceptable or better', () => {
    expect(estimateStrength('orbit lantern velvet quartz').score).toBeGreaterThanOrEqual(2);
    expect(estimateStrength('Xk9#mQ2vLp7$wZ').score).toBeGreaterThanOrEqual(3);
    expect(estimateStrength('violet-harbor-quartz-7391').score).toBeGreaterThanOrEqual(2);
  });

  it('is monotonic in length for the same pattern', () => {
    expect(estimateStrength('Xk9#mQ2vLp7$wZ-extra-chars').bits).toBeGreaterThan(estimateStrength('Xk9#mQ2vLp7$wZ').bits);
  });

  it('enforces length and strength for vault passwords', () => {
    expect(passwordProblem('short')).toMatch(/at least 10/);
    expect(passwordProblem('password1234')).toMatch(/easy to guess/);
    expect(passwordProblem('violet-harbor-quartz-7391')).toBeNull();
  });
});

describe('passphrase generator', () => {
  it('uses a 2048-word list and produces the requested number of unique-looking words', () => {
    expect(WORDLIST).toHaveLength(2048);
    expect(new Set(WORDLIST).size).toBe(2048);
    const p = generatePassphrase(6);
    expect(p.split('-')).toHaveLength(6);
    expect(p.split('-').every((w) => WORDLIST.includes(w))).toBe(true);
    expect(generatePassphrase(6)).not.toBe(p); // 66 bits: collision is astronomically unlikely
  });

  it('generated passphrases always pass the vault password rule', () => {
    for (let i = 0; i < 25; i++) expect(passwordProblem(generatePassphrase(6))).toBeNull();
  });

  it('is roughly uniform over the wordlist (no modulo bias)', () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 2000; i++) {
      const w = generatePassphrase(5, ' ').split(' ');
      for (const x of w) counts.set(x, (counts.get(x) ?? 0) + 1);
    }
    expect(counts.size).toBeGreaterThan(1500); // ~10 000 draws over 2048 words
  });
});
