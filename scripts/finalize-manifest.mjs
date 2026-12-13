// Post-build step: turns dist/manifest.json (copied from public/manifest.json) into the
// manifest for a given target.
//   chrome   - sideload build: injects the public `key` so the unpacked extension ID is stable
//              (moving/rebuilding the folder no longer wipes your vault).
//   store    - Chrome Web Store / Edge Add-ons: no `key` (the store assigns the ID).
//   firefox  - EXPERIMENTAL: event-page background, gecko settings, no offscreen permission.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] ?? 'chrome';
const manifestPath = resolve(root, 'dist/manifest.json');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

manifest.version = pkg.version;

if (target === 'chrome') {
  const key = readFileSync(resolve(root, 'scripts/dev-extension-key.pub'), 'utf8').trim();
  manifest.key = key;
  const id = [...createHash('sha256').update(Buffer.from(key, 'base64')).digest().subarray(0, 16)]
    .map((b) => String.fromCharCode(97 + (b >> 4)) + String.fromCharCode(97 + (b & 15)))
    .join('');
  console.log(`[manifest] chrome sideload build - stable extension id: ${id}`);
} else if (target === 'store') {
  delete manifest.key;
  console.log('[manifest] store build - no key (the store assigns the extension id)');
} else if (target === 'firefox') {
  delete manifest.key;
  delete manifest.minimum_chrome_version;
  manifest.permissions = manifest.permissions.filter((p) => p !== 'offscreen');
  manifest.background = { scripts: ['background.js'], type: 'module' };
  manifest.browser_specific_settings = {
    gecko: {
      // CHANGE THIS to an id you own (an email-style string or a GUID) before submitting to AMO.
      id: '2thenticator@example.invalid',
      strict_min_version: '128.0',
      data_collection_permissions: { required: ['none'] },
    },
  };
  console.log('[manifest] firefox build (experimental) - set browser_specific_settings.gecko.id before publishing');
} else {
  throw new Error(`Unknown target "${target}" (use chrome | store | firefox)`);
}

writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
