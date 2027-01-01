# 2thenticator - 2FA Authenticator
![preview](store/images/github-social-preview-1280x640.png)
A local-first, encrypted two-factor authenticator for Chrome/Brave/Edge (Manifest V3; experimental
Firefox build), inspired by Proton Authenticator: next-code preview, automatic service icons, QR screen
capture, site-aware autofill - and no account, no 2thenticator server. Your secrets stay in your browser,
and only leave it (encrypted) if you opt in to browser sync.

![stack](https://img.shields.io/badge/stack-React%2019%20%2B%20Vite%20%2B%20Tailwind%20v4-6d4aff)

**Links:** [Privacy policy](https://seracoder.github.io/2thenticator/privacy/) ·
[Website](https://seracoder.github.io/2thenticator/) · [Report a problem](https://github.com/seracoder/2thenticator/issues) ·
[Changelog](CHANGELOG.md) · [Security policy](SECURITY.md)

## Install

- **Chrome Web Store:** link will be added here once the listing is live.
- **From source (unpacked)** - see below.

## Install (unpacked)

1. Build it: `npm install && npm run build`
2. Open `chrome://extensions` (or `brave://extensions`), enable **Developer mode**
3. Click **Load unpacked** and select the `dist/` folder
4. Pin the icon, click it, and set a master password

The sideload build embeds a public key (`scripts/dev-extension-key.pub`), so the extension ID is
**stable** - rebuilding or moving the folder no longer creates a "new" extension with an empty vault.
Don't delete the extension without an encrypted backup: removing it deletes its storage.

### Store / Firefox builds

```bash
npm run build:store    # release/2thenticator-store-<version>.zip  (no `key`; Chrome Web Store / Edge Add-ons)
npm run build:firefox  # release/2thenticator-firefox-<version>.zip (EXPERIMENTAL, untested in Firefox)
```

Before publishing to Firefox AMO, change `browser_specific_settings.gecko.id` in
`scripts/finalize-manifest.mjs`.

## Features

**Codes**
- TOTP (RFC 6238) with SHA-1/256/512, 6–8 digits, custom periods · HOTP (RFC 4226) · **Steam Guard**
- **Next-code preview** on every card with a countdown ring - click the big code to copy, the small
  one to copy the next code
- Optional clipboard auto-clear (30s–2min) via a background alarm and an offscreen document, so it
  works after the popup closes. Grant the optional *clipboard read* permission and it only clears if
  the clipboard still holds the code you copied

**Vault & security**
- AES-256-GCM encryption, key derived from your master password via **Argon2id** (64 MiB, 3
  passes); stored only in `chrome.storage.local`. Early development vaults that used PBKDF2 still open
  and are upgraded automatically at the next unlock
- Session key lives in RAM-only `chrome.storage.session` - closing the browser locks the vault.
  Locking (manual or auto) applies to **every** open extension page immediately
- Auto-lock timer (1m–1h or never), lock-now button, privacy blur
- Password strength meter, a 10-character minimum, and a random-passphrase generator
- **Opt-in** "Remember on this computer" (stores the key beside the vault - convenience over
  security, off by default). While on, auto-lock is disabled; *Lock now* still locks
- No password recovery by design; use encrypted backups (with a "last backup" indicator + reminders)

**Entries**
- Search, pin favorites, drag-and-drop **or keyboard** reorder (Move up/down), sort by issuer/recency,
  list & grid layouts
- **Groups** (filter chips), per-entry **notes** (e.g. where the recovery codes are) and **website**
- Edit with advanced options (type, algorithm, digits, period, counter)
- Trash with restore + permanent delete
- Trash contents stay encrypted inside the vault

**Service icons (automatic - or manual)**
- 130+ bundled brand icons (Simple Icons CC0 + multicolor logos for brands removed upstream:
  Microsoft, Amazon, LinkedIn, Adobe, Kraken, …) - resolved entirely offline
- Unknown issuers: colored letter avatar by default. **Optional** (off by default, Appearance →
  "Fetch icons for unknown services"): Simple Icons CDN → DuckDuckGo/Google favicon, which reveals the
  names of your services to those sites
- Manual override per entry: pick from the bundled set (searchable), paste an https image URL, or
  upload an image (downscaled to 96×96 and stored encrypted in the vault); "Auto" restores the
  issuer-based icon

**Adding codes**
- Paste `otpauth://` links, manual entry, or **scan a QR from your screen** (screenshot capture,
  Ctrl+V of a screenshot, or an uploaded image; region select; offline decoding)
- **Google Authenticator "Export accounts" QR codes** work directly in the scanner (multi-QR exports
  are tracked: "QR 2 of 3")
- Bulk import (auto-detected, duplicates skipped): Google Authenticator, **Aegis**, **2FAS**,
  **Proton Authenticator** - plain **and password-protected** - plus andOTP (plain), Bitwarden JSON,
  Steam maFiles, otpauth lists and plain base32 secrets. Aegis/2FAS groups and notes are kept

**Export**
- Encrypted `.2thenticator.json` backups (Argon2id, independent password, confirmation field, and
  **verified by decrypting the file before it counts as a backup**)
- Plain JSON and otpauth lists (each behind a confirmation warning)

**Extras**
- **Site-aware autofill**: the popup puts the codes for the page you're on in a "For this site"
  section with a one-click **Fill**. The script only fills a field that really looks like a code
  field (or the one you focused), never a password/username box, and handles one-digit-per-box
  layouts (uses `activeTab` - no broad host permissions)
- **Look-alike page warning**: if an entry has a website (or the issuer is a domain) and the current
  page isn't on it, you're asked before anything is filled
- Global shortcut (default <kbd>Alt+Shift+A</kbd>) - customizable at `chrome://extensions/shortcuts`
- System / light / dark themes
- Optional countdown badge on the toolbar icon

## Browser sync (optional)

Off by default. When you turn it on (**Manage → Sync**), an encrypted copy of your vault is kept in your
browser's own extension sync (`chrome.storage.sync`), so your codes follow you between your browsers -
without any 2thenticator server or extra account.

- **End-to-end encrypted.** The snapshot is compressed and AES-256-GCM-encrypted with your vault key before it
  leaves the device. The sync provider sees ciphertext plus a little metadata (vault id, KDF parameters,
  salt, revision, timestamp). Device names are encrypted too.
- **One master password everywhere.** A new browser restores the synced vault from the setup screen (or joins
  from **Sync**) by typing it. Change the password on one device and the others are asked for the new one;
  their own unsynced changes are merged in, not lost.
- **Merging, not overwriting.** Each entry is last-writer-wins; permanent deletions are remembered as
  tombstones (90 days) so they aren't undone; HOTP counters never move backwards; no write happens when
  nothing changed.
- **Limits.** Browser sync gives ~100 KB (≈ a few hundred accounts; the Sync page shows usage) and rate-limits
  writes (handled with automatic retry). Settings, backups and "Remember on this computer" are not synced.
- **Does your browser actually sync extension data?** Chrome: yes (Google account sync). Edge: expected
  (Microsoft account sync). Brave, Vivaldi, Opera: depends on their sync service carrying extension data -
  not verified. Make sure *Extensions* is included in the browser's sync settings. The Sync page lists the
  devices that have checked in, so you can tell within minutes whether it is really syncing. If it isn't,
  use encrypted backups to move your codes.
- **Security trade-off.** The synced ciphertext lives in a cloud account, so a weak master password is easier
  to attack offline than a local-only vault. Turning sync on asks for your master password and warns if it
  is not strong (Argon2id makes guessing expensive, but a passphrase is what protects you).

Optional end-to-end test (two simulated browsers, real UI, headless Chromium): see `test/harness/`.

## Permissions & privacy

| Permission | Why |
| --- | --- |
| `storage` | Encrypted vault + settings, locally |
| `alarms` | Auto-lock enforcement, badge updates, clipboard clear |
| `activeTab` + `scripting` | Screen capture for QR scan and code autofill on the page you're on - only after you invoke the extension |
| `clipboardWrite` | Copy codes to the clipboard |
| `offscreen` | A hidden helper page that clears the clipboard after a delay (service workers can't) |
| `clipboardRead` *(optional, asked only when you enable auto-clear)* | Clear the clipboard only if it still contains the code you copied |

The extension CSP allows `'wasm-unsafe-eval'` (and nothing else beyond `'self'`) solely so the
Argon2id key derivation can run as WebAssembly.

No analytics, no remote code, no accounts. **Out of the box the extension makes no network requests.**
The only requests it can ever make are the optional icon lookups (off by default) and an image URL
you explicitly paste for an entry's icon.
If you turn on browser sync, your *browser* (not 2thenticator) uploads the encrypted snapshot to its own sync
service (Google, Microsoft, Brave, …); the extension itself still makes no network requests.

## Security model

```
master password ──Argon2id(64 MiB, t=3, salt)──► AES-256-GCM key
                                                  │
              chrome.storage.local ◄── encrypt ───┘   {kdf, salt, iv, ciphertext}
              (vault file)
key cache: chrome.storage.session (RAM, cleared on browser exit) - re-validated on every access
opt-in: chrome.storage.local "persistedKey" (survives reboots, weaker; removed by Lock now)
```

Losing the master password means losing the vault - there is no backdoor. Export encrypted backups
regularly (Manage → Import / Export). See [SECURITY.md](SECURITY.md) for the threat model and how to
report a vulnerability.

## Development

```bash
npm install
npm run build        # typecheck + dist/ (re-run after changes, then reload the extension)
npm run dev          # vite build --watch
npm run configure -- --name "Your Name" --github your-username --email you@example.com
                     # fills the license holder / GitHub / contact placeholders (one-time)
npm run check:placeholders   # fails if any are left (build:store and the Pages workflow run it)
npm run licenses     # regenerate THIRD_PARTY_NOTICES.md
npm run store:assets # regenerate the Chrome Web Store images (see store/tools)
npm test             # vitest unit tests (RFC vectors, crypto, locking, importers, autofill, icons)
npm run e2e          # playwright end-to-end (loads dist/ in headless Chromium)
npm run icons:brands # regenerate the bundled icon set from simple-icons + Iconify
```

Unit tests cover RFC 6238 / RFC 4226 official test vectors, vault crypto round-trips (Argon2id and
legacy PBKDF2), locking semantics, cross-page write safety, URI parsing, every importer (including
password-protected Aegis / 2FAS / Proton exports), the autofill content script (jsdom), domain
matching, password strength and the icon resolver. The e2e suite creates a vault, adds an entry and
verifies the displayed code against an independent TOTP implementation, plus lock/unlock, themes,
import, encrypted export/restore, trash and the autofill bridge.

## Icon attribution

Brand icons rendered from [Simple Icons](https://simpleicons.org) (CC0); brands removed upstream
come from [gilbarbara/logos](https://github.com/gilbarbara/logos) and Font Awesome (CC BY 4.0,
used for Amazon and AWS glyphs). All trademarks belong to their respective owners and are used
solely to identify services. Built with assistance from ZCode.

## License and forking

Licensed under the **Apache License 2.0** - see [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party
components are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

You are free to use, modify, fork and redistribute 2thenticator, including commercially, provided that you:

1. **Keep credit.** Keep the [LICENSE](LICENSE) and the [NOTICE](NOTICE) file (with the attribution in it)
   in your copy, and carry the NOTICE attribution into your documentation or About screen.
2. **State your changes.** Mark modified files as changed (Apache License 2.0, section 4).
3. **Use your own name and logo.** The name “2thenticator” and its logo are not licensed for use as the name or
   branding of a derivative work (section 6) - please name your fork and your store listing differently, and say
   it is based on 2thenticator.

A link back to this repository is always appreciated.
