# 089: a single-player save that never reached the store was lost on reload without a word

- **Where:** `play/index.html` (the SYNCFS block, `__omwSyncfs`; the single-player boot).
- **What:** single player saves into MEMFS-backed IDBFS and flushes it to IndexedDB with
  `FS.syncfs`. A flush that fails (the site's storage is full: `QuotaExceededError`) was said only in
  the page log (`[syncfs] ...`). A full store fails every later flush the same way, so the game
  kept "saving" into memory, and the next reload (or a closed tab) had none of those saves.
- **How to reproduce:** fill the site's quota (DevTools > Application > Storage, "Simulate custom
  storage quota" low), play single player, F5, reload: the quicksave is gone, and nothing said so.
- **Who:** every single-player player on a nearly full disk, or a browser with a small per-site
  quota (private windows, some mobile browsers). Online play saves on the server and is not hit.
- **Severity:** medium (silent loss of progress).
- **Root cause:** the flush's error had no consumer but the page log.
- **Fix (OT3-1535):** the flush hands its outcome to `window.__omwSyncFailed` (an error, or null for
  a good flush; not the closed-connection case that is reopened and retried at once). The
  single-player boot sets it to `__spSyncFailedHandler(__spToast)`: once per failing run of
  flushes (a good flush ends the run) a page notice says the last save was not stored, names a full
  store, and says to download the save (Esc) or free space and save again. This is the vanilla
  "Failed to save game" word, not a new HUD element; it is the same page notice as the
  durable-storage warning.
- **Proof:** `server/test/spsaveflush.test.ts` (the flush reports error and success; the handler
  says it once per run and names a full store). Needs an engine rebake (index.html ships in the
  engine image); not run in the harness.
