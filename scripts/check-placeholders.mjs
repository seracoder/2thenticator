// Fails if publish-critical files still contain the YOUR_* placeholders (used by `build:store`
// and by the GitHub Pages workflow, so a privacy page with "YOUR_EMAIL" can never go live).
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS = /YOUR_(NAME|GITHUB_USERNAME|REPO|EMAIL)/;
const CHECK = ['NOTICE', 'package.json', 'src/config/links.ts', 'site', 'README.md', 'SECURITY.md'];
const only = process.argv.includes('--site') ? ['site'] : CHECK;

const hits = [];
const walk = (p) => {
  const full = join(root, p);
  if (!existsSync(full)) return;
  if (statSync(full).isDirectory()) return readdirSync(full).forEach((f) => walk(join(p, f)));
  readFileSync(full, 'utf8').split('\n').forEach((line, i) => TOKENS.test(line) && hits.push(`${p}:${i + 1}: ${line.trim().slice(0, 90)}`));
};
only.forEach(walk);

if (hits.length) {
  console.error('Placeholders still present - run: npm run configure -- --name "..." --github ... --email ...\n');
  console.error(hits.join('\n'));
  process.exit(1);
}
console.log('No placeholders left.');
