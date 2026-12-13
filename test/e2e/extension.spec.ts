import { createHmac } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, expect, chromium, type BrowserContext, type Page } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dist = path.join(root, 'dist');

// ---------- reference TOTP (independent implementation via node:crypto) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32ToBytes(secret: string): Buffer {
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of secret.replace(/=+$/, '')) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}
function referenceTotp(secretB32: string, timeMs: number, step = 30, digits = 6): string {
  const counter = Math.floor(timeMs / 1000 / step);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', b32ToBytes(secretB32)).update(buf).digest();
  const off = mac[mac.length - 1]! & 0xf;
  const bin = ((mac[off]! & 0x7f) << 24) | (mac[off + 1]! << 16) | (mac[off + 2]! << 8) | mac[off + 3]!;
  return String(bin % 10 ** digits).padStart(digits, '0');
}

// ---------- tiny local test-page server (for the autofill bridge) ----------
let server: http.Server;
let serverUrl: string;
base.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const empty = new URL(req.url ?? '/', 'http://x').pathname === '/empty';
    res.setHeader('Content-Type', 'text/html');
    res.end(
      empty
        ? '<!doctype html><html><body><h1>nothing here</h1></body></html>'
        : `<!doctype html><html><body>
            <h1>Sign in</h1>
            <form>
              <input id="username" name="username" />
              <input id="otp" name="otp" autocomplete="one-time-code" placeholder="6-digit code" />
            </form>
          </body></html>`,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  serverUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});
base.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

// ---------- extension fixture ----------
const test = base.extend<{ context: BrowserContext; extensionId: string }>({
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    });
    await use(context);
    await context.close();
  },
  extensionId: async ({ context }, use) => {
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 20_000 });
    await use(new URL(worker.url()).host);
  },
});
export { test, expect };

const PASSWORD = 'Violet-Harbor-Quartz-7391';
const BACKUP_PASSWORD = 'Lantern-Orbit-Velvet-5520';
const SECRET = 'JBSWY3DPEHPK3PXP';
const strip = (s: string | null) => (s ?? '').replace(/\s+/g, '');

async function openPopup(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  return page;
}
async function openOptions(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  return page;
}

test('full vault lifecycle: setup → add → code matches reference → lock → theme → import → export/restore → trash', async ({ context, extensionId }) => {
  test.setTimeout(180_000);
  const popup = await openPopup(context, extensionId);

  // ---- setup ----
  await expect(popup.getByText('Create your vault')).toBeVisible();
  await popup.getByPlaceholder('Master password').fill(PASSWORD);
  await popup.getByPlaceholder('Confirm password').fill(PASSWORD);
  await popup.getByRole('button', { name: 'Create vault' }).click();
  await expect(popup.getByRole('button', { name: 'New' })).toBeVisible();

  // ---- add entry via otpauth URI ----
  await popup.getByRole('button', { name: 'New' }).click();
  await popup.getByPlaceholder('otpauth://totp/…').fill(
    `otpauth://totp/E2E:tester@example.com?secret=${SECRET}&issuer=E2E`,
  );
  await popup.getByRole('button', { name: 'Use', exact: true }).click();
  await expect(popup.getByPlaceholder('GitHub')).toHaveValue('E2E');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(popup.getByText('E2E added')).toBeVisible();

  // ---- displayed code matches the reference implementation ----
  const copyBtn = popup.getByLabel('Copy code for E2E');
  await expect(copyBtn).toBeVisible();
  await expect(copyBtn).toHaveText(/^\d{3} \d{3}$/);
  const displayed = strip(await copyBtn.textContent());
  const nextBtn = popup.getByLabel('Copy next code for E2E');
  const displayedNext = strip(await nextBtn.locator('span.font-mono').textContent());
  const now = Date.now();
  const window0 = referenceTotp(SECRET, now);
  const window1 = referenceTotp(SECRET, now + 30_000);
  const window2 = referenceTotp(SECRET, now + 60_000);
  expect([window0, window1]).toContain(displayed);
  expect([window0, window1, window2]).toContain(displayedNext);
  expect(displayedNext).not.toBe(displayed);

  // countdown ring shows a small second count
  await expect(popup.getByText(/^\d+$/).first()).toBeVisible();

  // ---- lock and unlock ----
  await popup.getByLabel('Lock now').click();
  await expect(popup.getByText('Vault locked')).toBeVisible();
  await popup.getByPlaceholder('Master password').fill('wrong-password');
  await popup.getByRole('button', { name: 'Unlock' }).click();
  await expect(popup.getByText('Wrong password.')).toBeVisible();
  await popup.getByPlaceholder('Master password').fill(PASSWORD);
  await popup.getByRole('button', { name: 'Unlock' }).click();
  await expect(popup.getByLabel('Copy code for E2E')).toBeVisible();

  // ---- options: theme switch ----
  const options = await openOptions(context, extensionId);
  await options.getByRole('button', { name: 'Appearance' }).click();
  await options.getByRole('button', { name: 'dark', exact: true }).click();
  await expect
    .poll(() => options.evaluate(() => document.documentElement.classList.contains('dark')))
    .toBe(true);
  await options.getByRole('button', { name: 'light', exact: true }).click();
  await expect
    .poll(() => options.evaluate(() => document.documentElement.classList.contains('dark')))
    .toBe(false);

  // ---- options: import an Aegis backup ----
  await options.getByRole('button', { name: 'Import / Export' }).click();
  await options.getByPlaceholder(/or paste here/).fill(
    JSON.stringify({
      db: {
        entries: [
          { type: 'totp', name: 'someone@example.com', issuer: 'AegisTest', info: { secret: 'GEZDGNBVGY3TQOJQ', algo: 'SHA1', digits: 6, period: 30 } },
        ],
      },
    }),
  );
  await options.getByRole('button', { name: 'Preview import' }).click();
  await expect(options.getByText(/1 entry ready|1 entries ready/)).toBeVisible();
  await options.getByRole('button', { name: 'Add to vault' }).click();
  await expect(options.getByText('Imported 1 entry')).toBeVisible();
  await options.getByRole('button', { name: 'Entries' }).click();
  await expect(options.getByText(/Entries \(2\)/)).toBeVisible();

  // ---- edit dialog: typed values must persist (regression: instant revert) ----
  await options.getByLabel('Menu for E2E').click();
  await options.getByRole('button', { name: 'Edit' }).click();
  const editDialog = options.getByRole('dialog');
  const issuerField = editDialog.getByPlaceholder('GitHub');
  await expect(issuerField).toHaveValue('E2E');
  await issuerField.fill('E2E Renamed');
  await editDialog.getByPlaceholder('you@example.com').fill('renamed@example.com');
  // values survive re-renders (500ms ticker runs several times)
  await options.waitForTimeout(1200);
  await expect(issuerField).toHaveValue('E2E Renamed');
  await editDialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(options.getByText('E2E Renamed')).toBeVisible();

  // ---- manual icon override: pick a bundled brand, then back to auto ----
  await options.getByLabel('Menu for E2E Renamed').click();
  await options.getByRole('button', { name: 'Edit' }).click();
  const iconDialog = options.getByRole('dialog', { name: /^Edit / });
  await iconDialog.getByRole('button', { name: 'Choose…' }).click();
  const pickerDialog = options.getByRole('dialog', { name: 'Choose an icon' });
  await pickerDialog.getByPlaceholder('Search icons…').fill('gitlab');
  await pickerDialog.getByRole('button', { name: 'GitLab' }).click();
  await expect(iconDialog.locator('[data-icon="slug:gitlab"]')).toBeVisible();
  await iconDialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(options.locator('[data-icon="slug:gitlab"]').first()).toBeVisible();

  // back to auto
  await options.getByLabel('Menu for E2E Renamed').click();
  await options.getByRole('button', { name: 'Edit' }).click();
  const autoDialog = options.getByRole('dialog', { name: /^Edit / });
  await autoDialog.getByRole('button', { name: 'Auto', exact: true }).click();
  await autoDialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(options.locator('[data-icon="auto"]').first()).toBeVisible();

  // ---- export an encrypted backup and restore it into a fresh page ----
  await options.getByRole('button', { name: 'Import / Export' }).click();
  const downloadPromise = options.waitForEvent('download');
  await options.getByRole('button', { name: 'Encrypted backup…' }).click();
  const backupPage = options.getByRole('dialog');
  await backupPage.getByPlaceholder('Backup password', { exact: true }).fill(BACKUP_PASSWORD);
  await backupPage.getByPlaceholder('Confirm backup password').fill(BACKUP_PASSWORD);
  await backupPage.getByRole('button', { name: 'Download backup' }).click();
  const download = await downloadPromise;
  const backupPath = path.join(root, 'test', '.tmp-backup.json');
  await download.saveAs(backupPath);
  const backup = JSON.parse(await import('node:fs').then((fs) => fs.promises.readFile(backupPath, 'utf8')));
  expect(backup.app).toBe('2thenticator-backup');
  expect(backup.kdf.type).toBe('argon2id');
  expect(String(backup.ct).length).toBeGreaterThan(0);

  await options.locator('input[type=file]').setInputFiles(backupPath);
  await options.getByRole('dialog').getByPlaceholder('Backup password').fill(BACKUP_PASSWORD);
  await options.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
  await expect(options.getByText(/Restored \d+ new/)).toBeVisible();

  // ---- trash: delete + restore ----
  await options.getByRole('button', { name: 'Entries' }).click();
  await options.getByLabel('Menu for AegisTest').click();
  await options.getByRole('button', { name: 'Move to trash' }).click();
  await expect(options.getByText(/Entries \(1\)/)).toBeVisible();
  await options.getByRole('button', { name: /^Trash/ }).click();
  await expect(options.getByText('Trash (1)')).toBeVisible();
  await options.getByRole('button', { name: 'Restore' }).click();
  await expect(options.getByText('Restored', { exact: true })).toBeVisible();
  await options.getByRole('button', { name: 'Entries' }).click();
  await expect(options.getByText(/Entries \(2\)/)).toBeVisible();

  // ---- reload popup: still unlocked (session key), still correct ----
  await popup.reload();
  await expect(popup.getByLabel('Copy code for E2E')).toBeVisible({ timeout: 15_000 });
});

test('autofill bridge fills the best-matching input and reports misses', async () => {
  const browser = await chromium.launch({ channel: 'chromium', headless: true });
  const page = await browser.newPage();
  await page.goto(serverUrl);

  await page.addScriptTag({ path: path.join(dist, 'content.js') });
  const fill = (code: string) =>
    page.evaluate(
      (c) => (window as unknown as { __twothFill: (s: string) => { ok: boolean; reason?: string } }).__twothFill(c),
      code,
    );

  // autocomplete="one-time-code" input wins over the username field
  const result = await fill('654321');
  expect(result).toEqual({ ok: true });
  await expect(page.locator('#otp')).toHaveValue('654321');
  await expect(page.locator('#username')).toHaveValue('');

  // focused input wins over the otp field
  await page.locator('#username').focus();
  expect(await fill('111222')).toEqual({ ok: true });
  await expect(page.locator('#username')).toHaveValue('111222');

  // pages without inputs fail gracefully
  await page.goto(`${serverUrl}/empty`);
  await page.addScriptTag({ path: path.join(dist, 'content.js') });
  expect(await fill('000000')).toEqual({ ok: false, reason: 'no-input' });

  await browser.close();
});

test('locking in the popup locks an already-open manager tab (regression)', async ({ context, extensionId }) => {
  test.setTimeout(120_000);
  const popup = await openPopup(context, extensionId);
  await popup.getByPlaceholder('Master password').fill(PASSWORD);
  await popup.getByPlaceholder('Confirm password').fill(PASSWORD);
  await popup.getByRole('button', { name: 'Create vault' }).click();
  await expect(popup.getByRole('button', { name: 'New' })).toBeVisible();

  const options = await openOptions(context, extensionId);
  await expect(options.getByText('Vault unlocked')).toBeVisible();

  await popup.getByLabel('Lock now').click();
  await expect(popup.getByText('Vault locked')).toBeVisible();

  // The manager tab must notice (storage event / 5 s poll) instead of staying readable.
  await expect(options.getByRole('heading', { name: 'Vault locked' })).toBeVisible({ timeout: 15_000 });
  await options.getByPlaceholder('Master password').fill('definitely-wrong-password');
  await options.getByRole('button', { name: 'Unlock' }).click();
  await expect(options.getByText('Wrong password.')).toBeVisible();
  await options.getByPlaceholder('Master password').fill(PASSWORD);
  await options.getByRole('button', { name: 'Unlock' }).click();
  await expect(options.getByText('Vault unlocked')).toBeVisible();
});
