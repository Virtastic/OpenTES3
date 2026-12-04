# 170: the screenshot key wrote into the tab's IndexedDB

- **Where:** `openmw/apps/openmw/engine.cpp` (the screen capture operation), `play/index.html`
  (block `SHOTSAVE`).
- **What:** the screenshot key (F12 by default) wrote a PNG to `.../data-home/openmw/screenshots`
  on IDBFS. "notify on saved screenshot" is off by default, so nothing said so; the player could
  never open the file, and every image (several MB at 1080p) took IndexedDB quota that the
  single-player saves share (finding 089: a save that does not fit is lost).
- **Reproduce:** press F12 in game a few times; nothing visible happens; the IndexedDB grows.
- **Who:** single player and online. **Severity:** low.
- **Fix:** on the web build the engine hands each written file to `window.__omwScreenshot`
  (MAIN_THREAD_EM_ASM from the work queue), which downloads it as `opentes3-<time>.png` (the key
  press is the user activation) and unlinks the copy; the vanilla message still follows when
  enabled. OT3-1644.
- **Proof:** `server/test/screenshot-download.test.ts` (3 pass). Needs an engine rebake.
- **Note:** F12 also opens the browser's developer tools in Chrome and Edge; the key is rebindable
  in Options > Controls, and the page does not try to fight the browser for it.
