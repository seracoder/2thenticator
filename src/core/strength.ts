// Password strength estimation + passphrase generation. Heuristic (not zxcvbn), tuned to be
// conservative: dictionary words, repeats, sequences and common passwords are all discounted.
import { WORDLIST } from './wordlist';

export interface Strength {
  score: 0 | 1 | 2 | 3 | 4;
  bits: number;
  label: 'Very weak' | 'Weak' | 'Fair' | 'Good' | 'Strong';
}

const WORDS = new Map<string, number>(WORDLIST.map((w) => [w, 11])); // 2048 words = 11 bits each

// Very common passwords / words: cheap to guess (~7 bits each as a token).
const COMMON = [
  'password', 'passw0rd', 'passwort', 'letmein', 'welcome', 'admin', 'administrator', 'login', 'master', 'qwerty', 'qwertyuiop',
  'asdfgh', 'asdfghjkl', 'zxcvbn', 'iloveyou', 'monkey', 'dragon', 'football', 'baseball', 'sunshine', 'princess', 'shadow', 'superman',
  'batman', 'trustno', 'freedom', 'whatever', 'starwars', 'hello', 'secret', 'changeme', 'default', 'computer', 'internet', 'google',
  'summer', 'winter', 'spring', 'autumn', 'ashley', 'michael', 'jessica', 'charlie', 'pokemon', 'naruto', 'killer', 'soccer', 'hockey',
  'mustang', 'harley', 'ranger', 'tigger', 'buster', 'jordan', 'thomas', 'robert', 'daniel', 'andrew', 'matthew', 'hunter', 'lovely',
  'test', 'guest', 'user', 'root', 'abc', 'abcdef', 'qazwsx', 'zaq', 'pass', 'word', 'love', 'angel', 'family', 'friend', 'vault',
];
for (const w of COMMON) WORDS.set(w, Math.min(WORDS.get(w) ?? 99, 7));

// Famous phrases that appear in every cracking dictionary, checked on the letters-only form.
const FAMOUS = new Set([
  'correcthorsebatterystaple', 'thequickbrownfox', 'thequickbrownfoxjumpsoverthelazydog', 'opensesame', 'hunter', 'trustno',
  'iloveyou', 'letmein', 'welcomehome', 'passwordpassword', 'masterpassword', 'mysecretpassword', 'yourpasswordhere',
]);

const LEET: Record<string, string> = { '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };
const KEY_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890'];

function charCost(c: string): number {
  if (/[a-z]/.test(c)) return 4.7;
  if (/[A-Z]/.test(c)) return 5.2;
  if (/[0-9]/.test(c)) return 3.3;
  if (/[\s\-_.,]/.test(c)) return 1.5;
  if (/[\x21-\x7e]/.test(c)) return 5.0;
  return 7; // non-ASCII
}

function inKeyRow(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return KEY_ROWS.some((row) => {
    const i = row.indexOf(x);
    return i >= 0 && Math.abs(i - row.indexOf(y)) === 1 && row.indexOf(y) >= 0;
  });
}

export function estimateBits(pw: string): number {
  if (!pw) return 0;
  const chars = [...pw];
  const lettersOnly = pw.toLowerCase().replace(/[^a-z]/g, '');
  if (FAMOUS.has(lettersOnly)) return 12;
  const lower = chars.map((c) => LEET[c.toLowerCase()] ?? c.toLowerCase());
  const n = chars.length;

  // Per-character cost with discounts for repeats and sequences.
  const cost: number[] = chars.map((c, i) => {
    let v = charCost(c);
    if (i > 0) {
      const prev = chars[i - 1]!;
      if (c === prev) v *= 0.15;
      else if (Math.abs(c.codePointAt(0)! - prev.codePointAt(0)!) === 1 || inKeyRow(prev, c)) v *= 0.3;
    }
    return v;
  });

  // dp[i] = cheapest way to encode the first i chars, as characters or dictionary words.
  const dp = new Array<number>(n + 1).fill(Infinity);
  dp[0] = 0;
  for (let i = 1; i <= n; i++) {
    dp[i] = dp[i - 1]! + cost[i - 1]!;
    for (let len = 3; len <= Math.min(i, 12); len++) {
      const seg = lower.slice(i - len, i).join('');
      const w = WORDS.get(seg);
      if (w === undefined || !/^[a-z]+$/.test(seg)) continue;
      const original = chars.slice(i - len, i).join('');
      const extra = original === seg ? 0 : 2; // capitalisation / leetspeak is a small extra guess
      dp[i] = Math.min(dp[i]!, dp[i - len]! + w + extra);
    }
  }
  return Math.max(0, dp[n]!);
}

export function estimateStrength(pw: string): Strength {
  const bits = Math.round(estimateBits(pw));
  const score = bits < 28 ? 0 : bits < 36 ? 1 : bits < 50 ? 2 : bits < 64 ? 3 : 4;
  const label = (['Very weak', 'Weak', 'Fair', 'Good', 'Strong'] as const)[score];
  return { score, bits, label };
}

export const MIN_PASSWORD_LENGTH = 10;

/** Returns a user-facing reason the password is unacceptable for a vault, or null if OK. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (estimateStrength(pw).score < 2) {
    return 'That is too easy to guess. Try a passphrase of 4+ random words (or use the generator).';
  }
  return null;
}

/** Cryptographically random passphrase, e.g. "tiger-lamp-orbit-fence-yellow-cabin" (66 bits for 6 words). */
export function generatePassphrase(words = 6, separator = '-'): string {
  const picks = crypto.getRandomValues(new Uint16Array(words));
  // 2048 = 2^11 divides 2^16 evenly, so masking is unbiased.
  return [...picks].map((n) => WORDLIST[n & 0x7ff]!).join(separator);
}
