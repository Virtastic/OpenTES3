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

## Review (pass 111)

- The first fix was a no-op: `WriteScreenshotToFileOperation` calls its callback with the **bare
  file name** (`screenshot000.png`), so the page's `FS.readFile` looked in the FS cwd and found
  nothing: no download through the hook and no unlink. The download players did get came from an
  older `MAIN_THREAD_EM_ASM` block in `components/sceneutil/screencapture.cpp`, which never removed
  the file. So the visible part of the finding was already handled; the real defect was the quota.
- Now `ScreenCaptureToPage` carries the screenshot directory and hands the page the full path; the
  older block is removed, so there is one download path (download + unlink).
- Threading: the call runs on a work-queue pthread and is proxied synchronously to the browser main
  thread (the engine runs there; no PROXY_TO_PTHREAD). A main-thread wait in `stop()` /
  `waitTillDone()` cannot deadlock: Emscripten's main-thread futex wait runs the proxied queue.
  One `$0`, no top-level commas in the JS body.
- `emasm-args.test.ts` never scanned `MAIN_THREAD_EM_ASM` / `MAIN_THREAD_ASYNC_EM_ASM` (`\bEM_ASM`
  has no word boundary after `_`); its pattern now covers them.
- Proof: `screenshot-download.test.ts` 4/4 (the new case fails 2/4 on the pass-110 engine sources),
  `emasm-args.test.ts` 2/2, tsc clean. Engine rebake.
