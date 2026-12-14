// Generates every Chrome Web Store listing image from the REAL built extension (../../dist):
//   store/images/store-icon-128x128.png           128x128   (store icon, 96px art + 16px padding)
//   store/images/promo-small-440x280.png          440x280   (required)
//   store/images/promo-marquee-1400x560.png       1400x560  (optional)
//   store/images/screenshot-1…5-1280x800.png (the store forbids listing other products' names in metadata)      1280x800  (24-bit, no alpha)
//   store/images/github-social-preview-1280x640.png
//
// Run:  npm run build   (project root)   then   cd store/tools && npm install && npm run assets
// It drives the built popup/manager pages in headless Chromium with a simulated chrome.* API (the same
// one the sync harness uses), seeds demo accounts, captures real UI states and composes them.
import http from 'node:http';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import { PNG } from 'pngjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(HERE, '../..');
const DIST = join(ROOT, 'dist');
const TPL = join(HERE, 'templates');
const CACHE = join(HERE, '.cache');
const OUT = join(ROOT, 'store/images');
const FAKE = readFileSync(join(ROOT, 'test/harness/fake-chrome.js'), 'utf8');
const COMPOSE_ONLY = process.argv.includes('--compose-only'); // reuse the captures in .cache (after a failed compose)
if (!COMPOSE_ONLY) rmSync(CACHE, { recursive: true, force: true });
mkdirSync(CACHE, { recursive: true });
mkdirSync(OUT, { recursive: true });

const PW = 'Violet-Harbor-Quartz-7391';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- demo accounts (made-up secrets and addresses) ---------------------------------------------
// [issuer, label, secret, website, group, note]
const ACCOUNTS = [
  ['GitHub', 'alex@example.com', 'JBSWY3DPEHPK3PXP', 'github.com', 'Work', 'Recovery codes are in the safe'],
  ['Google', 'alex.rivera@gmail.com', 'GEZDGNBVGY3TQOJQ', 'google.com', 'Personal', ''],
  ['Cloudflare', 'alex@example.com', 'MFRGGZDFMZTWQ2LK', '', 'Work', ''],
  ['Discord', 'alex', 'NBSWY3DPEB3W64TM', '', 'Personal', ''],
  ['Dropbox', 'alex@example.com', 'ORSXG5DJNZTSA43F', '', 'Personal', 'Shared family folder'],
  ['Proton', 'alex@proton.me', 'KRSXG5CTMVRXEZLU', '', 'Personal', ''],
  ['Slack', 'alex@acme.dev', 'MZXW6YTBOI4TQMJA', '', 'Work', ''],
];
const uri = ([issuer, label, secret]) => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(label)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;

// ---- static server: built extension + templates + cached captures -------------------------------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const fontCss = readdirSync(join(DIST, 'assets')).filter((f) => f.endsWith('.css')).find((f) => readFileSync(join(DIST, 'assets', f), 'utf8').includes('Inter Variable'));
if (!fontCss) throw new Error('Could not find the built font CSS in dist/assets — run "npm run build" first.');
const serve = async (dir, rel, res, inject = false) => {
  const file = join(dir, normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  try {
    let body = await readFile(file);
    if (inject && file.endsWith('.html')) body = Buffer.from(body.toString().replace('<!--FONTS-->', `<link rel="stylesheet" href="/assets/${fontCss}">`));
    res.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream');
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end('not found');
  }
};
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname === '/bg.html') return (res.setHeader('content-type', 'text/html'), res.end('<!doctype html><meta charset="utf-8"><script type="module" src="/background.js"></script>'));
  if (pathname.startsWith('/tpl/')) return serve(TPL, pathname.slice(5), res, true);
  if (pathname.startsWith('/cache/')) return serve(CACHE, pathname.slice(7), res);
  return serve(DIST, pathname, res);
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}`;

// The bundled Chromium targets serverless hosts and runs single-process, which is fine for the capture
// session but can crash after many pages; so every composed image gets its own fresh browser.
const launch = async () => puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: 'shell' });
let browser = COMPOSE_ONLY ? null : await launch();

// ---- simulated browsers ------------------------------------------------------------------------
const syncStore = {};
const allPages = [];
const broadcast = (changes) => allPages.forEach((p) => p.evaluate((c) => window.__syncChanged && window.__syncChanged(c), changes).catch(() => {}));
async function wire(page, deviceName) {
  allPages.push(page);
  await page.evaluateOnNewDocument(FAKE);
  await page.evaluateOnNewDocument((name) => {
    // recognisable device name for the Sync screenshot + no toasts in captures
    if (!localStorage.getItem('local:sync')) localStorage.setItem('local:sync', JSON.stringify({ enabled: false, deviceId: crypto.randomUUID(), deviceName: name, rev: 0, status: 'off' }));
    document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '.anim-toast{display:none!important}'; document.head.append(s); });
  }, deviceName);
  await page.exposeFunction('__syncOp', async (op, arg) => {
    if (op === 'get') {
      const keys = arg === null ? Object.keys(syncStore) : Array.isArray(arg) ? arg : [arg];
      return Object.fromEntries(keys.filter((k) => k in syncStore).map((k) => [k, JSON.parse(JSON.stringify(syncStore[k]))]));
    }
    const changes = {};
    if (op === 'set') for (const [k, v] of Object.entries(arg)) { changes[k] = { oldValue: syncStore[k], newValue: v }; syncStore[k] = JSON.parse(JSON.stringify(v)); }
    if (op === 'remove') for (const k of Array.isArray(arg) ? arg : [arg]) if (k in syncStore) { changes[k] = { oldValue: syncStore[k] }; delete syncStore[k]; }
    if (Object.keys(changes).length) broadcast(changes);
  });
}
async function device(name) {
  const ctx = await browser.createBrowserContext();
  const open = async (path, vp, scheme = 'light') => {
    const p = await ctx.newPage();
    await wire(p, name);
    await p.setViewport(vp);
    await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
    await p.goto(BASE + path, { waitUntil: 'load' });
    return p;
  };
  const bg = await open('/bg.html', { width: 300, height: 200 });
  return { ctx, bg, open };
}
const POPUP_VP = { width: 380, height: 600, deviceScaleFactor: 2 };
const WIN_VP = { width: 1100, height: 700, deviceScaleFactor: 2 };
const shot = (page, name) => page.screenshot({ path: join(CACHE, name), type: 'png' });
const text = (p) => p.evaluate(() => document.body.innerText);
const waitText = async (p, re, t = 20000) => {
  try {
    await p.waitForFunction((s) => new RegExp(s).test(document.body.innerText), { timeout: t }, re.source);
  } catch (e) {
    console.error(`\nTimed out waiting for ${re}. The page shows:\n---\n${await text(p)}\n---`);
    throw e;
  }
};
const theme = (p, scheme) => p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);

if (!COMPOSE_ONLY) {
// ================================================================ device A: vault + demo accounts
console.log('Device A: creating the vault and demo accounts…');
const A = await device('Work laptop');
const popup = await A.open('/popup.html', POPUP_VP, 'light');
await popup.type('input[placeholder="Master password"]', PW);
await popup.type('input[placeholder="Confirm password"]', PW);
await popup.click('button ::-p-text(Create vault)');
await popup.waitForSelector('button ::-p-text(New)');
for (const acc of ACCOUNTS) {
  await popup.click('button ::-p-text(New)');
  await popup.waitForSelector('[role=dialog]');
  await popup.evaluate((s) => document.execCommand('insertText', false, s), uri(acc));
  await popup.keyboard.press('Enter');
  if (acc[3]) await popup.type('input[placeholder="github.com"]', acc[3]);
  if (acc[4] || acc[5]) {
    // The dialog remembers that "Advanced" was opened for the previous account, so only click when it is closed.
    await popup.evaluate(() => {
      const btn = [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Advanced options');
      if (btn) btn.click();
    });
    await popup.waitForSelector('input[placeholder="Work, Personal, Gaming…"]');
    if (acc[4]) await popup.type('input[placeholder="Work, Personal, Gaming…"]', acc[4]);
    if (acc[5]) await popup.type('[role=dialog] textarea', acc[5]);
  }
  await popup.click('button ::-p-text(Save)');
  await popup.waitForFunction(() => !document.querySelector('[role=dialog]'));
}
await sleep(900); // icons + countdown rings settle
await shot(popup, 'popup-light.png');
console.log('  captured: codes list (light)');

// ---- site-aware popup, then look-alike warning (dark)
await theme(popup, 'dark');
await popup.evaluate(() => localStorage.setItem('fake:tabUrl', 'https://github.com/login'));
await popup.reload({ waitUntil: 'load' });
await waitText(popup, /For github\.com/);
await sleep(700);
await shot(popup, 'popup-dark-site.png');
console.log('  captured: "For github.com" (dark)');

await popup.evaluate(() => localStorage.setItem('fake:tabUrl', 'https://github.com.account-verify.example/login'));
await popup.reload({ waitUntil: 'load' });
await popup.waitForSelector('button[aria-label="Menu for GitHub"]');
await popup.click('button[aria-label="Menu for GitHub"]');
await popup.click('[role=menuitem] ::-p-text(Autofill on page)');
await waitText(popup, /isn.t the usual website/);
await sleep(500);
await shot(popup, 'popup-dark-warn.png');
console.log('  captured: look-alike warning (dark)');

// ---- manager pages
const optsLight = await A.open('/options.html#entries', WIN_VP, 'light');
await waitText(optsLight, /GitHub/);
await sleep(900);
await shot(optsLight, 'window-entries.png');
await optsLight.goto(BASE + '/options.html#security', { waitUntil: 'load' });
await optsLight.reload({ waitUntil: 'load' });
await waitText(optsLight, /Argon2id/);
await sleep(600);
await shot(optsLight, 'window-security.png');
console.log('  captured: manager entries + security pages (light)');

// ================================================================ sync (two devices)
console.log('Sync: enabling on A, restoring on B…');
const optsDark = await A.open('/options.html#sync', WIN_VP, 'dark');
await waitText(optsDark, /Turn on sync/);
await optsDark.click('button ::-p-text(Turn on sync)');
await optsDark.waitForSelector('[role=dialog]');
await optsDark.type('input[aria-label="Master password"]', PW);
await optsDark.click('[role=dialog] button ::-p-text(Turn on)');
await waitText(optsDark, /Up to date/);
const B = await device('Home desktop');
const bPopup = await B.open('/popup.html', POPUP_VP, 'dark');
await waitText(bPopup, /Use your synced vault instead/);
await bPopup.type('input[aria-label="Synced vault master password"]', PW);
await bPopup.click('button ::-p-text(Restore synced vault)');
await bPopup.waitForSelector('button ::-p-text(New)', { timeout: 30000 });
await sleep(2500);
await optsDark.reload({ waitUntil: 'load' });
await waitText(optsDark, /Home desktop/, 30000);
await sleep(800);
await shot(optsDark, 'window-sync.png');
console.log('  captured: sync page with two devices (dark)');
await browser.close();
}

// ================================================================ composition
console.log('Composing store images…');
const toRgb = (buf) => { // 24-bit PNG without alpha, as the store requires for screenshots and promo images
  const png = PNG.sync.read(buf);
  return PNG.sync.write(png, { colorType: 2, inputColorType: 6, inputHasAlpha: true });
};
async function compose(template, params, w, h, outName, { rgb = true, transparent = false } = {}) {
  for (let attempt = 1; ; attempt++) {
    const b = await launch();
    try {
      const comp = await b.newPage();
      comp.on('pageerror', (e) => console.error('  [page error]', e.message));
      comp.on('response', (r) => r.status() >= 400 && console.error('  [http', r.status() + ']', r.url().slice(0, 90)));
      await comp.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
      await comp.goto(`${BASE}/tpl/${template}?${new URLSearchParams(params)}`, { waitUntil: 'load' });
      await comp.waitForFunction(() => document.documentElement.dataset.ready === '1' || !document.querySelector('script[src="/tpl/q.js"]'));
      await comp.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
      await comp.evaluate(() => document.fonts.ready);
      const buf = await comp.screenshot({ type: 'png', omitBackground: transparent });
      writeFileSync(join(OUT, outName), rgb ? toRgb(buf) : buf);
      console.log('  wrote', outName);
      return;
    } catch (e) {
      if (attempt >= 3) throw e;
      console.error(`  retrying ${outName} (${e.message.split('\n')[0]})`);
    } finally {
      await b.close().catch(() => {});
    }
  }
}

await compose('shot-popup.html', { title: 'All your 2FA codes in one encrypted vault', sub: 'Real service icons, live countdowns, and the next code at a glance.', chips: 'Dark & light|Next-code preview|One-click copy', img: 'popup-light.png' }, 1280, 800, 'screenshot-1-codes-1280x800.png');
await compose('shot-window.html', { title: 'Organize with groups, notes and search', sub: 'Keep work and personal accounts apart, note where recovery codes live, and find any account instantly.', img: 'window-entries.png' }, 1280, 800, 'screenshot-2-groups-1280x800.png');
await compose('shot-duo.html', { title: 'Fills the right site — and warns you about fakes', sub: 'Codes for the page you’re on, and a warning before a look-alike domain gets one.', labelA: 'github.com — the real site', labelB: 'github.com.account-verify.example — a fake', imgA: 'popup-dark-site.png', imgB: 'popup-dark-warn.png' }, 1280, 800, 'screenshot-3-autofill-1280x800.png');
await compose('shot-window.html', { title: 'Optional sync, end-to-end encrypted', sub: 'Uses your browser’s own sync — there is no 2thenticator server and no extra account to create.', img: 'window-sync.png' }, 1280, 800, 'screenshot-4-sync-1280x800.png');
await compose('shot-window.html', { title: 'Locked down by default', sub: 'Argon2id + AES-256-GCM, auto-lock, clipboard auto-clear, and fully open source.', img: 'window-security.png' }, 1280, 800, 'screenshot-5-security-1280x800.png');
await compose('marquee.html', { title: 'Your 2FA codes. Encrypted. Yours.', sub: 'A private, open-source authenticator with an offline vault and optional sync.', imgA: 'popup-light.png', imgB: 'popup-dark-site.png' }, 1400, 560, 'promo-marquee-1400x560.png');
await compose('tile.html', {}, 440, 280, 'promo-small-440x280.png');
await compose('marquee.html', { title: 'Your 2FA codes. Encrypted. Yours.', sub: 'Open-source authenticator for your browser.', imgA: 'popup-light.png', imgB: 'popup-dark-site.png' }, 1280, 640, 'github-social-preview-1280x640.png');
await compose('icon.html', {}, 128, 128, 'store-icon-128x128.png', { rgb: false, transparent: true });

// ---- verify exactly what the store checks
const EXPECT = { 'screenshot-1-codes-1280x800.png': [1280, 800, true], 'screenshot-2-groups-1280x800.png': [1280, 800, true], 'screenshot-3-autofill-1280x800.png': [1280, 800, true], 'screenshot-4-sync-1280x800.png': [1280, 800, true], 'screenshot-5-security-1280x800.png': [1280, 800, true], 'promo-small-440x280.png': [440, 280, true], 'promo-marquee-1400x560.png': [1400, 560, true], 'github-social-preview-1280x640.png': [1280, 640, true], 'store-icon-128x128.png': [128, 128, false] };
let bad = 0;
for (const [f, [w, h, noAlpha]] of Object.entries(EXPECT)) {
  const png = PNG.sync.read(readFileSync(join(OUT, f)), { skipRescale: true });
  const hdr = readFileSync(join(OUT, f)).subarray(24, 26); // bit depth, colour type
  const ok = png.width === w && png.height === h && (!noAlpha || hdr[1] === 2);
  if (!ok) bad++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${f}  ${png.width}x${png.height}  colourType=${hdr[1]} ${noAlpha ? '(must be 2 = RGB, no alpha)' : ''}`);
}
server.close();
if (bad) process.exit(1);
