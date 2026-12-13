// One-time setup of the public-facing placeholders (license holder, GitHub URLs, contact email).
//   npm run configure -- --name "Jane Doe" --github janedoe --email jane@example.com [--repo 2thenticator]
// Replaces YOUR_NAME / YOUR_GITHUB_USERNAME / YOUR_REPO / YOUR_EMAIL in the files listed below.
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const values = {
  YOUR_NAME: args.name,
  YOUR_GITHUB_USERNAME: args.github,
  YOUR_REPO: args.repo ?? '2thenticator',
  YOUR_EMAIL: args.email,
};
const missing = Object.entries(values).filter(([, v]) => !v || v.startsWith('--')).map(([k]) => k);
if (missing.length) {
  console.error('Usage: npm run configure -- --name "Your Name" --github your-username --email you@example.com [--repo 2thenticator]');
  console.error('Missing:', missing.join(', '));
  process.exit(1);
}
if (!/^[A-Za-z0-9-]+$/.test(values.YOUR_GITHUB_USERNAME)) throw new Error('--github must be a GitHub username (letters, digits, dashes)');
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.YOUR_EMAIL)) throw new Error('--email does not look like an email address');

const TARGETS = ['NOTICE', 'README.md', 'SECURITY.md', 'CHANGELOG.md', 'package.json', 'src/config/links.ts', 'store/LISTING.md', 'site', '.github'];
const files = [];
const walk = (p) => {
  const full = join(root, p);
  if (!existsSync(full)) return;
  if (statSync(full).isDirectory()) readdirSync(full).forEach((f) => walk(join(p, f)));
  else if (/\.(md|html|css|json|ts|yml|yaml|txt|svg|xml)$/i.test(full) || full.endsWith('NOTICE')) files.push(full);
};
TARGETS.forEach(walk);

let changed = 0;
for (const file of files) {
  let text = readFileSync(file, 'utf8');
  const before = text;
  for (const [token, value] of Object.entries(values)) text = text.split(token).join(value);
  if (text !== before) {
    writeFileSync(file, text);
    changed++;
    console.log('updated', file.slice(root.length + 1));
  }
}
console.log(`\nDone: ${changed} file(s) updated. Run "npm run check:placeholders" to confirm nothing is left.`);
