# Changelog

All notable changes are listed here. The project follows [Semantic Versioning](https://semver.org/).

## 1.0.0 - first public release

### Core
- Local-first, encrypted vault: AES-256-GCM with a key derived from the master password via Argon2id.
- TOTP, HOTP and Steam Guard codes, next-code preview, countdown rings, one-click copy.
- 133 bundled brand icons that work offline; letter avatars otherwise. Online icon lookups are optional and off by default.
- Groups, notes, per-entry website, pinning, search, drag-and-drop and keyboard reordering, trash with restore.
- Light and dark themes, privacy blur, keyboard-accessible dialogs.

### Adding and moving accounts
- Scan a QR code from the screen (including Google Authenticator export codes), paste `otpauth://` links, or enter manually.
- Import from Google Authenticator, Aegis, 2FAS and Proton Authenticator (plain and password-protected),
  andOTP, Bitwarden JSON, Steam maFiles, otpauth lists and base32 lists.
- Encrypted backups (verified when created) with reminders; plain exports behind a warning.

### Autofill
- Site-aware popup ("For this site" with one-click Fill), look-alike-domain warning, split one-digit-per-box fields.
- Fills only fields that look like code fields; never guesses.

### Security
- Auto-lock and "Lock now" apply to every open extension page; optional, clearly labelled "Remember on this computer".
- Password strength meter, passphrase generator, 10-character minimum.
- Clipboard auto-clear via a background alarm and offscreen document (optional clipboard-read permission).
- No network requests unless an optional feature is switched on. No analytics, no remote code.

### Optional browser sync
- End-to-end-encrypted vault kept in the browser's own extension sync; no 2thenticator server.
- New devices restore from the setup screen; password changes, deletions, quota and write-rate limits handled;
  device list shows whether other devices are really checking in.

### Project
- Apache License 2.0 with NOTICE; third-party notices; privacy policy site and GitHub Pages workflow;
  CI and release workflows; Chrome Web Store listing assets generated from the real UI.
