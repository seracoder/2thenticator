// Zips dist/ into release/2thenticator-<target>-<version>.zip (for store upload or sharing).
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] ?? 'chrome';
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const dist = resolve(root, 'dist');

const files = {};
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else files[relative(dist, full).split('\\').join('/')] = readFileSync(full);
  }
})(dist);

mkdirSync(resolve(root, 'release'), { recursive: true });
const out = resolve(root, 'release', `2thenticator-${target}-${version}.zip`);
writeFileSync(out, zipSync(files, { level: 9 }));
console.log(`[package] ${Object.keys(files).length} files -> ${out}`);
