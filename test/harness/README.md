# Sync end-to-end harness (optional)

Drives the **real built extension** (popup, manager and background worker pages) in headless Chromium
with two isolated "browsers" that share a fake `chrome.storage.sync`. It checks, through the actual UI:

- turning sync on, restoring a vault on a fresh device from the setup screen
- an entry added on one device appearing live in the other (via the background workers)
- trash/moves propagating, device list, no plaintext in sync storage
- changing the master password on one device: the other is asked for it, the old one is refused,
  rejoining works, locking/unlocking works with the new password, sync continues
- "Turn off and delete" and the other device reporting the missing copy

```bash
npm run build                 # in the project root
cd test/harness
npm install                   # separate install (downloads a bundled headless Chromium, ~60 MB)
npm run sync
```

Screenshots are written to `out/`. This is a faithful emulation, not a real browser's sync service: it
cannot tell you how Chrome, Edge, Brave, … actually transport `chrome.storage.sync` data.
