// Optional end-to-end test of browser sync. Run `npm run build` in the project root first, then:
//   cd test/harness && npm install && npm run sync
// It serves ../../dist itself, launches headless Chromium, and plays two "browsers" (A and B), each with
// a popup, a manager tab and a background-worker page, connected by a fake chrome.storage.sync.
import http from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const DIST = join(HERE, '../../dist');
const OUT = join(HERE, 'out');
mkdirSync(OUT, { recursive: true });
const FAKE = readFileSync(join(HERE, 'fake-chrome.js'), 'utf8');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname === '/bg.html') {
    res.setHeader('content-type', 'text/html');
    return res.end('<!doctype html><meta charset="utf-8"><script type="module" src="/background.js"></script>');
  }
  const file = join(DIST, normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  try {
    const body = await readFile(file);
    res.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream');
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end('not found');
  }
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}`;
const PW = 'Violet-Harbor-Quartz-7391';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) process.exitCode = 1; };

const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: 'shell' });
const syncStore = {};            // the shared "browser sync" (Google/Microsoft side)
const allPages = [];
let syncWrites = 0;

const broadcast = (changes) => allPages.forEach((p) => p.evaluate((c) => window.__syncChanged && window.__syncChanged(c), changes).catch(() => {}));
async function wire(page) {
  allPages.push(page);
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message.split('\n')[0]));
  await page.evaluateOnNewDocument(FAKE);
  await page.exposeFunction('__syncOp', async (op, arg) => {
    if (op === 'get') {
      const keys = arg === null ? Object.keys(syncStore) : Array.isArray(arg) ? arg : [arg];
      return Object.fromEntries(keys.filter((k) => k in syncStore).map((k) => [k, JSON.parse(JSON.stringify(syncStore[k]))]));
    }
    if (op === 'set') {
      const changes = {};
      for (const [k, v] of Object.entries(arg)) { changes[k] = { oldValue: syncStore[k], newValue: v }; syncStore[k] = JSON.parse(JSON.stringify(v)); }
      syncWrites++; broadcast(changes); return;
    }
    if (op === 'remove') {
      const changes = {};
      for (const k of Array.isArray(arg) ? arg : [arg]) if (k in syncStore) { changes[k] = { oldValue: syncStore[k] }; delete syncStore[k]; }
      if (Object.keys(changes).length) { syncWrites++; broadcast(changes); }
    }
  });
}

async function newDevice(name) {
  const ctx = await browser.createBrowserContext();
  const mk = async (url, vp) => { const p = await ctx.newPage(); await wire(p); if (vp) await p.setViewport(vp); await p.goto(BASE + url, { waitUntil: 'networkidle0' }); return p; };
  const bg = await mk('/bg.html');
  return { name, ctx, bg, mk };
}
const text = (p) => p.evaluate(() => document.body.innerText);
const waitText = (p, re, timeout = 15000) => p.waitForFunction((s) => new RegExp(s).test(document.body.innerText), { timeout }, re.source);

// ---------------------------------------------------------------- Device A: create vault, add entry, turn sync on
console.log('--- Device A');
const A = await newDevice('A');
const aPopup = await A.mk('/popup.html', { width: 380, height: 600, deviceScaleFactor: 2 });
await aPopup.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
await aPopup.type('input[placeholder="Master password"]', PW);
await aPopup.type('input[placeholder="Confirm password"]', PW);
await aPopup.click('button ::-p-text(Create vault)');
await aPopup.waitForSelector('button ::-p-text(New)');
await aPopup.click('button ::-p-text(New)');
await aPopup.waitForSelector('[role=dialog]');
await aPopup.evaluate(() => document.execCommand('insertText', false, 'JBSWY3DPEHPK3PXP'));
await aPopup.keyboard.press('Enter');
await aPopup.type('input[placeholder="GitHub"]', 'GitHub');
await aPopup.click('button ::-p-text(Save)');
await aPopup.waitForFunction(() => !document.querySelector('[role=dialog]'));
ok(/GitHub/.test(await text(aPopup)), 'A: entry GitHub added in the popup');

const aOpts = await A.mk('/options.html#sync', { width: 1100, height: 900 });
await aOpts.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
await waitText(aOpts, /Turn on sync/);
await aOpts.screenshot({ path: OUT + '/sync-1-disabled.png' });
await aOpts.click('button ::-p-text(Turn on sync)');
await aOpts.waitForSelector('[role=dialog]');
await aOpts.type('input[aria-label="Master password"]', 'wrong-password-here');
await aOpts.click('[role=dialog] button ::-p-text(Turn on)');
await waitText(aOpts, /not your master password/);
ok(true, 'A: wrong master password is rejected when enabling');
await aOpts.$eval('input[aria-label="Master password"]', (e) => { e.value = ''; });
await aOpts.focus('input[aria-label="Master password"]');
await aOpts.keyboard.down('Control'); await aOpts.keyboard.press('KeyA'); await aOpts.keyboard.up('Control');
await aOpts.keyboard.type(PW);
await aOpts.click('[role=dialog] button ::-p-text(Turn on)');
await waitText(aOpts, /Up to date/);
ok('2th.meta' in syncStore, 'A: encrypted snapshot appeared in browser sync storage');
ok(!JSON.stringify(syncStore).includes('GitHub') && !JSON.stringify(syncStore).includes('JBSWY3DPEHPK3PXP'), 'A: sync storage contains no plaintext issuer/secret');
await sleep(600);
await aOpts.screenshot({ path: OUT + '/sync-2-enabled-A.png' });

// ---------------------------------------------------------------- Device B: new browser restores from sync
console.log('--- Device B');
const B = await newDevice('B');
const bPopup = await B.mk('/popup.html', { width: 380, height: 600, deviceScaleFactor: 2 });
await bPopup.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
await waitText(bPopup, /Use your synced vault instead/);
ok(true, 'B: fresh setup screen offers "Use your synced vault instead"');
await bPopup.screenshot({ path: OUT + '/sync-3-setup-restore.png' });
await bPopup.type('input[aria-label="Synced vault master password"]', PW);
await bPopup.click('button ::-p-text(Restore synced vault)');
await bPopup.waitForSelector('button ::-p-text(New)', { timeout: 20000 });
await waitText(bPopup, /GitHub/);
ok(true, 'B: restored the vault from sync - GitHub entry present');

// ---------------------------------------------------------------- live propagation through the real background workers
console.log('--- propagation');
await bPopup.click('button ::-p-text(New)');
await bPopup.waitForSelector('[role=dialog]');
await bPopup.evaluate(() => document.execCommand('insertText', false, 'GEZDGNBVGY3TQOJQ'));
await bPopup.keyboard.press('Enter');
await bPopup.type('input[placeholder="GitHub"]', 'Cloudflare');
await bPopup.click('button ::-p-text(Save)');
await bPopup.waitForFunction(() => !document.querySelector('[role=dialog]'));
await waitText(aPopup, /Cloudflare/, 20000);
ok(true, 'A: Cloudflare added on B appeared in A’s open popup (via background workers + browser sync)');

// edit on A (soft delete -> trash) must reach B
await aPopup.click('button[aria-label="Menu for GitHub"]');
await aPopup.click('[role=menuitem] ::-p-text(Move to trash)');
await aPopup.waitForFunction(() => !/GitHub/.test(document.body.innerText));
await bPopup.waitForFunction(() => !/GitHub/.test(document.body.innerText), { timeout: 20000 });
ok(true, 'B: GitHub moved to trash on A disappeared from B');

// ---------------------------------------------------------------- Sync page shows devices
await waitText(aOpts, /Cloudflare|Devices/);
await aOpts.reload({ waitUntil: 'networkidle0' });
await waitText(aOpts, /Chrome on|This device/, 20000).catch(() => {});
await sleep(800);
const t = await text(aOpts);
ok(/\(this device\)/.test(t), 'A: Sync page lists this device');
ok(/seen /.test(t) && (t.match(/seen /g) || []).length >= 2, 'A: Sync page lists BOTH devices (B’s heartbeat arrived)');
await aOpts.screenshot({ path: OUT + '/sync-4-enabled-two-devices.png' });

// ---------------------------------------------------------------- master password change on A -> B must ask, then converge
console.log('--- password change');
const NEWPW = 'Lantern-Orbit-Velvet-5520';
const bOpts = await B.mk('/options.html#sync', { width: 1100, height: 900 });
await bOpts.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
await waitText(bOpts, /Up to date/);
ok(/\(\w{4}\)/.test(await text(bOpts)), 'default device names carry a short id suffix');
await aOpts.goto(BASE + '/options.html#security', { waitUntil: 'networkidle0' });
await aOpts.reload({ waitUntil: 'networkidle0' });
await aOpts.click('button ::-p-text(Change password)');
await aOpts.waitForSelector('[role=dialog]');
await aOpts.type('input[aria-label="Current password"]', PW);
await aOpts.type('input[placeholder="New password"]', NEWPW);
await aOpts.type('input[placeholder="Confirm new password"]', NEWPW);
await aOpts.click('[role=dialog] button ::-p-text(Change)');
await aOpts.waitForFunction(() => !document.querySelector('[role=dialog]'), { timeout: 20000 });
await waitText(bOpts, /master password was changed on another device/, 25000);
ok(true, 'B: Sync page asks for the new password after A changed it');
await waitText(bPopup, /Sync needs your password/, 15000);
ok(true, 'B: popup shows the "Sync needs your password" notice');
await bPopup.screenshot({ path: OUT + '/sync-5-b-popup-notice.png' });
await bOpts.screenshot({ path: OUT + '/sync-6-b-rejoin.png' });

await bOpts.type('input[aria-label="Synced vault master password"]', PW); // OLD password must not work
await bOpts.click('button ::-p-text(Rejoin)');
await waitText(bOpts, /not the synced vault’s current master password/);
ok(true, 'B: the OLD password is refused');
await bOpts.$eval('input[aria-label="Synced vault master password"]', (e) => e.focus());
await bOpts.keyboard.down('Control'); await bOpts.keyboard.press('KeyA'); await bOpts.keyboard.up('Control');
await bOpts.keyboard.type(NEWPW);
await bOpts.click('button ::-p-text(Rejoin)');
await waitText(bOpts, /Up to date/, 20000);
await bPopup.waitForFunction(() => !/Sync needs your password/.test(document.body.innerText), { timeout: 15000 });
ok(true, 'B: rejoined with the new password; notice cleared');

// B locks and unlocks with the NEW password; A adds an entry that must still reach B
await bPopup.click('button[aria-label="Lock now"]');
await bPopup.waitForSelector('input[placeholder="Master password"]');
await bPopup.type('input[placeholder="Master password"]', NEWPW);
await bPopup.click('button ::-p-text(Unlock)');
await bPopup.waitForSelector('button ::-p-text(New)');
ok(true, 'B: unlocks with the new master password');
await aPopup.click('button ::-p-text(New)');
await aPopup.waitForSelector('[role=dialog]');
await aPopup.evaluate(() => document.execCommand('insertText', false, 'JBSWY3DPEHPK3PXQ'));
await aPopup.keyboard.press('Enter');
await aPopup.type('input[placeholder="GitHub"]', 'AfterRekey');
await aPopup.click('button ::-p-text(Save)');
await aPopup.waitForFunction(() => !document.querySelector('[role=dialog]'));
await waitText(bPopup, /AfterRekey/, 25000);
ok(true, 'B: an entry added on A after the password change still syncs');

// ---------------------------------------------------------------- turn off + delete synced copy
await aOpts.goto(BASE + '/options.html#sync', { waitUntil: 'networkidle0' });
await aOpts.reload({ waitUntil: 'networkidle0' });
await waitText(aOpts, /Turn off/);
await aOpts.click('button ::-p-text(Turn off…)');
await aOpts.waitForSelector('[role=dialog]');
await aOpts.click('[role=dialog] button ::-p-text(Turn off and delete copy)');
await waitText(aOpts, /Turn on sync/);
ok(!Object.keys(syncStore).some((k) => k.startsWith('2th.')), 'A: "Turn off and delete" removed everything from browser sync');
await waitText(bOpts, /synced copy is gone|Problem/, 25000);
ok(true, 'B: reports that the synced copy is gone (and keeps its entries)');
ok(/AfterRekey/.test(await text(bPopup)), 'B: local entries are untouched');
console.log('browser-sync writes total:', syncWrites);
await browser.close();
server.close();
