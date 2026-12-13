# Security

## Reporting a vulnerability

Please report security issues privately instead of opening a public issue: use GitHub's
[private vulnerability reporting](https://github.com/seracoder/2thenticator/security/advisories/new)
(repository → Security → Report a vulnerability) or email 41739275+seracoder@users.noreply.github.com. Include steps to reproduce and the
browser and extension versions. You will get an acknowledgement as soon as possible; please allow time for a
fix before disclosing publicly.

## Threat model

**Protects against**
- Someone copying your browser profile / disk: the vault is AES-256-GCM encrypted under a key derived
  from your master password with Argon2id (64 MiB, 3 passes). Issuer names, labels, notes and icons are
  inside the encrypted blob. Strength of the master password is what matters: use the generator.
- Casual access to an unlocked machine: auto-lock, *Lock now* (applies to every open extension page),
  privacy blur, clipboard auto-clear.
- Phishing of one-time codes via autofill: entries with a website warn before filling a different site.
- Malicious or corrupt backup/import files: KDF parameters are range-checked, imported entries are
  sanitised, icon URLs must be https/data:image.

**Does not protect against**
- Malware running as you, or a compromised browser/extension host (it can read the session key from
  memory while the vault is unlocked).
- A weak master password (offline guessing against a copied profile).
- **"Remember on this computer"**: when enabled the raw key is stored next to the vault. This is
  deliberately opt-in; with it on, anyone who can read the profile can read your codes.
- Shoulder-surfing while codes are displayed (use privacy blur).

## Design notes

- All cryptography is WebCrypto (AES-GCM, PBKDF2 for legacy/2FAS) plus audited libraries for the
  parts WebCrypto lacks: `hash-wasm` (Argon2id) and `@noble/hashes` (scrypt, for Aegis imports).
- A fresh random 96-bit IV is generated for every vault write; salts are 128-bit.
- The unlocked state lives only in `chrome.storage.session` (RAM, trusted contexts only) and is
  re-checked on every vault access, so a lock in one place locks everywhere.
- The service worker cannot access the clipboard; clearing is delegated to an offscreen document.
  Only a SHA-256 hash of the copied code is retained (in RAM) for the comparison.
- Network: none by default. Optional icon lookups send issuer names to third parties (disclosed in
  Appearance).

## Known limitations

- The password-strength meter is a heuristic, not an exhaustive guess-count model.
- Sync is optional and uses the browser's own extension sync. Whether a given browser (Brave, Vivaldi, Opera, …) actually carries extension data between devices is up to that browser and was not verified. Make encrypted backups regardless.
- The Firefox build is experimental and has not been tested in Firefox.

## Browser sync (optional)

What is stored in `chrome.storage.sync`: an AES-256-GCM ciphertext (compressed vault contents; the vault id
and salt are bound in as associated data) and a small plaintext meta record (vault id, KDF parameters, salt,
chunk layout, revision, timestamp, writer device id). Device names are encrypted with the vault key.

**Threats and behaviour**
- *Someone gets into your browser-sync account* (or the provider is compromised): they obtain the ciphertext
  and can guess your master password offline. Argon2id (64 MiB) makes that expensive; a strong passphrase
  is what actually protects you. Enabling sync asks for the master password and warns when it is weak.
- *The provider deletes, rolls back or replaces the data*: merging never discards newer local data (rollback
  heals on the next push); a missing copy is reported and can be re-uploaded; a replaced vault makes devices
  ask for the password again. The provider cannot forge content (AES-GCM) - it can only withhold or replay.
- *Hostile or corrupt sync data*: KDF parameters are range-checked, decompression is size-capped, entries
  are sanitised, chunk reassembly is verified.
- *Password change*: the salt changes; other devices detect it and require the new password before syncing.
- *Concurrent edits / clock skew*: per-entry last-writer-wins by timestamp; a device with a badly wrong
  clock can win conflicts it shouldn't. Tombstones expire after 90 days, so a device offline longer than
  that can bring back entries deleted elsewhere.
- All devices share one master password. "Remember on this computer", settings and backups are not synced.
