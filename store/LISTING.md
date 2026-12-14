# Chrome Web Store listing — everything to paste

Fill the dashboard (<https://chrome.google.com/webstore/devconsole>) from this file. Character limits are the
store's; counts below were checked. Replace nothing by hand: run `npm run configure` first (see the checklist),
and the URLs in this file are filled in for you.

---

## 0. Pre-flight checklist (do these first)

1. `npm run configure -- --name "Your Name" --github your-username --email you@example.com`
   (fills the license holder, GitHub links, privacy-policy contact; `--repo` if the repo isn't `2thenticator`).
2. Push to GitHub. In the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
   The `Deploy site` workflow then publishes `site/`. Confirm both URLs open:
   - `https://seracoder.github.io/2thenticator/` (landing page)
   - `https://seracoder.github.io/2thenticator/privacy/` (**privacy policy — needed in the dashboard**)
3. `npm run build:store` → `release/2thenticator-store-1.0.0.zip` (refuses to build while placeholders remain).
4. Load the build in Chrome once as a last check (`chrome://extensions` → Developer mode → Load unpacked → `dist/`,
   built by `build:store`): create a vault, add an account, copy a code, try Fill on a real login page.
5. Take a verified encrypted backup from your sideloaded copy — the store copy gets a **new extension ID**
   (a different ID means separate storage), so restore it there afterwards.

---

## 1. Store listing tab

| Field | Value |
|---|---|
| **Title** (from manifest, max 75) | `2thenticator` |
| **Summary** (from manifest `description`, max 132) | `Open-source 2FA authenticator: encrypted offline vault, TOTP/HOTP/Steam codes, QR scan, autofill and optional private sync.` *(123 chars)* |
| **Category** | **Productivity** (sub-category *Tools*, if offered). If the dashboard lists categories differently, choose the closest "Productivity / Tools". |
| **Language** | English |
| **Homepage URL** | `https://seracoder.github.io/2thenticator/` |
| **Support URL** | `https://github.com/seracoder/2thenticator/issues` |
| **Official URL** | none (leave empty) |
| **Mature content** | No |

### Description (paste as plain text; the store does not render Markdown)

```text
2thenticator is a free, open-source two-factor authenticator that lives in your browser. Your accounts are encrypted with your master password and stay on your device — no sign-up, no tracking, and no server of ours.

WHAT YOU GET
• TOTP and HOTP codes (and Steam-style 5-character codes) with a live countdown and a preview of the next code
• Real service icons for 130+ popular sites, bundled so they work offline
• One-click copy, with optional automatic clipboard clearing
• Groups, notes, search, pinning and drag-and-drop ordering
• Dark and light themes

ADD ACCOUNTS YOUR WAY
• Scan a QR code on your screen, including the export codes other authenticator apps produce
• Paste an otpauth:// link or type the secret
• Import your existing accounts from other authenticator and password-manager apps, including password-protected exports

AUTOFILL THAT LOOKS OUT FOR YOU
• Shows the codes for the website you are on and fills one in with a single click
• Warns you before a code is filled into a look-alike domain
• Only fills fields that look like code fields (or the one you selected)

BUILT FOR PRIVACY AND SECURITY
• AES-256-GCM encryption, with the key derived from your master password using Argon2id
• Auto-lock and "Lock now" that lock every open page at once
• Encrypted backups that are verified when created, with optional reminders
• No analytics, no ads, no remote code. The extension makes no network requests unless you switch on an optional feature
• Fully open source under the Apache License 2.0 — read and audit every line on GitHub

OPTIONAL SYNC, WITHOUT OUR SERVERS
Turn on Sync to keep your vault up to date across your own browsers using your browser's built-in extension sync. Your data is end-to-end encrypted before it leaves your device, so your browser vendor only ever sees ciphertext. Sync relies on your browser carrying extension data between devices, which varies by browser; the Sync page shows whether your other devices are checking in.

GOOD TO KNOW
• There is no password recovery. If you forget your master password your codes cannot be decrypted, so keep an encrypted backup.
• Online icon lookups for unknown services are OFF by default, because they would reveal which services you use.

PERMISSIONS, IN PLAIN WORDS
• storage — keeps your encrypted vault and settings
• alarms — auto-lock and delayed clipboard clearing
• activeTab and scripting — fill a code into the tab you are using, only when you click Fill
• clipboardWrite / offscreen — copy a code and clear it later
• clipboardRead (optional) — only if you enable auto-clear, so it never wipes something else you copied
The extension has no access to your browsing history and runs on no website until you ask it to.

Source code: https://github.com/seracoder/2thenticator
Privacy policy: https://seracoder.github.io/2thenticator/privacy/

2thenticator is an independent project. It is not affiliated with or endorsed by any service whose name or logo appears in the app; those marks belong to their owners and are shown only to identify the service a code belongs to.
```

### Graphic assets (all in `store/images/`)

| Dashboard field | File | Size |
|---|---|---|
| Store icon | `store-icon-128x128.png` | 128×128 |
| Screenshot 1 | `screenshot-1-codes-1280x800.png` | 1280×800 |
| Screenshot 2 | `screenshot-2-groups-1280x800.png` | 1280×800 |
| Screenshot 3 | `screenshot-3-autofill-1280x800.png` | 1280×800 |
| Screenshot 4 | `screenshot-4-sync-1280x800.png` | 1280×800 |
| Screenshot 5 | `screenshot-5-security-1280x800.png` | 1280×800 |
| Small promo tile (required) | `promo-small-440x280.png` | 440×280 |
| Marquee promo tile (optional) | `promo-marquee-1400x560.png` | 1400×560 |
| Promo video | none | — |

Screenshots and tiles are 24-bit PNG without alpha, as the store requires. They are real captures of the built
extension with made-up demo accounts; regenerate them any time with `npm run build` then
`cd store/tools && npm install && npm run assets` (see `store/tools/make-assets.mjs`).
`github-social-preview-1280x640.png` is for GitHub (repo → Settings → Social preview), not the store.

---

## 2. Privacy practices tab

**Single purpose** (max ~1000 chars):

```text
2thenticator has one purpose: to generate, store and manage two-factor authentication (2FA) one-time codes. Its features — adding accounts by QR code or import, filling a code into the page, encrypted backups and optional encrypted sync — all exist to help you use those codes.
```

**Permission justifications** (one box per permission):

| Permission | Justification to paste |
|---|---|
| `storage` | Stores the user's encrypted vault and settings in the extension's local storage, and (only if the user turns on Sync) the encrypted sync copy in the browser's sync storage. |
| `alarms` | Runs the auto-lock timer, the delayed clipboard clearing, and the periodic check for synced changes. |
| `activeTab` | When the user opens the extension, it reads the address of the current tab (only the hostname is used, on-device) to show matching accounts and to warn about look-alike sites; it also lets the user capture the visible tab to scan a QR code. Access is limited to the tab the user is on, and only after they click the extension. |
| `scripting` | Injects the small fill script into the active tab only when the user clicks Fill, to type the one-time code into the code field. |
| `clipboardWrite` | Copies a one-time code to the clipboard when the user clicks it. |
| `offscreen` | Creates a hidden helper page whose only job is to clear the clipboard after a delay, because extension service workers cannot access the clipboard. |
| `clipboardRead` (optional) | Requested only if the user enables automatic clipboard clearing, so the extension clears the clipboard only if it still contains the code that was copied, and never erases something else the user copied. |

**Host permissions:** none requested.

**Are you using remote code?** → **No.** All code is bundled in the package. (If the form asks about
`wasm-unsafe-eval`: it is used only to run the bundled Argon2id key-derivation WebAssembly module; nothing is downloaded or evaluated from the network.)

**Data usage** (what the extension collects/handles):

- Tick **Authentication information** — the extension stores the user's 2FA secrets and handles the master password. It is encrypted and stays on the device (or the user's own browser sync, if enabled); it is never sent to the developer.
- Leave all other categories unticked (no personal communications, location, financial, health, web history, user activity or website-content collection; the current tab's hostname is read on-device and never stored or transmitted).
- Tick all three certifications: data is **not sold** to third parties; **not used or transferred** for purposes unrelated to the item's single purpose; **not used or transferred** to determine creditworthiness or for lending.

> I could not confirm whether the dashboard expects purely on-device handling to be declared. Declaring
> "Authentication information" is the conservative, accurate choice; the answers above match the privacy policy.

**Privacy policy URL:** `https://seracoder.github.io/2thenticator/privacy/`

---

## 3. Distribution tab

| Field | Value |
|---|---|
| Visibility | Public |
| Distribution | All regions (or limit if you prefer) |
| Pricing | Free (no in-app purchases) |
| Publish | Choose "Defer publishing" if you want to press the button yourself after approval, otherwise automatic |

---

## 4. Test instructions (for the reviewer)

```text
No account or login is needed and the extension makes no network requests by default.

1. Click the 2thenticator toolbar icon. Choose a master password, e.g. reviewer-test-passphrase-2026, enter it twice and click "Create vault".
2. Click "New". In the first box paste: otpauth://totp/Example:test@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example   then press Enter, and click "Save". A 6-digit code with a countdown appears; click the code to copy it.
3. To try autofill: open any page with a one-time-code field, open the popup and click "Fill" (or the three-dot menu → "Autofill on page"). The extension fills only when you click, and only on the active tab.
4. Click the gear icon ("Manage") to see Sync, Import / Export, Security and Appearance. Sync needs two signed-in devices and is off by default; online icon lookups are also off by default.
5. Lock with the padlock icon and unlock again with the master password.

Source code: https://github.com/seracoder/2thenticator
```

---

## 5. Submit, then after approval

1. **Package tab** → upload `release/2thenticator-store-1.0.0.zip` (version `1.0.0`).
2. Fill the tabs above → **Submit for review**. Review time varies (usually days; extensions that handle
   sensitive data can take longer). A "needs more information" reply is normal — answer it in the dashboard.
3. When it is live: add the store link to `site/index.html` and the README, tag the release
   (`git tag v1.0.0 && git push --tags` — the `Release` workflow attaches the same zip to a GitHub release).
4. **Updating later:** raise `version` in `package.json` (the build copies it into the manifest — it must be higher
   than the published one), update `CHANGELOG.md`, `npm run build:store`, upload the new zip.
5. **Sync note:** `chrome.storage.sync` is per extension ID. Don't run a sideloaded build and the store build
   side by side expecting them to share synced data.

### Release notes for the first version

```text
First public release.
```

---

## 6. Things worth knowing

- **Keyword spam (rejected once — "Yellow Argon"):** the store treats a list of other products' names in the
  description (or in screenshots/promo images) as keyword stuffing. Don't name other authenticator/password
  apps anywhere in store metadata. Describe the capability generically ("import from other authenticator apps");
  the specific formats are documented in the README, which the store does not review.
- **Policy fit:** the store prohibits misleading claims. The listing says what is true: no server of ours, no analytics,
  sync is optional and depends on the browser's own sync, and there is no password recovery.
- **Trademarks:** brand names/logos appear only to identify services (nominative use) and the listing disclaims
  affiliation. If a rights holder objects, remove that brand from `src/platform/` icon data.
- **Don't** put "Google", "Authenticator" etc. in the *title*; the extension name is simply `2thenticator`.
- **Keep the claims current:** if you change what the extension sends over the network, update
  `site/privacy/index.html` *and* the Privacy practices answers *before* shipping the change.
