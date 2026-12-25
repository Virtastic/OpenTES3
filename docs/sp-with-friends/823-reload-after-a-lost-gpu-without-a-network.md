# 823: the page's reload after a lost GPU did not look whether there was a network

- **Where:** `play/index.html` (`window.__omwGpuReload`, used after a lost WebGPU device and a lost WebGL context).
- **What:** the page reloads 1.5 to 2.5 s after the loss. A laptop that wakes from sleep often has a lost GPU and no
  network for some seconds; the reload then ends on the browser's own "no internet" page, and the player is out of
  the game until they reload by hand.
- **Who:** read from the code, not seen live: a page that dies this way leaves no line in the server's log.
- **Severity:** medium.
- **Fix (OT3-2097, page only):** the page asks the server for itself (HEAD, no cache) every 2 s and reloads at the first
  answer. A server that answers with an error gets 30 s. The panel with its Reload button is up the whole time.
- **Proof:** `server/test/gpu-lost-reload.test.ts` (failed first); s1613 leg 2 runs the reload in a browser (unrun).
