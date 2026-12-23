# 1675: after a second lost graphics card in Chrome the page said "WebGL 2 is not available here" and forgot the change to WebGL2

- **Where:** `play/index.html` (`omwGlRefused`, `omwSelectRenderer`, `omwWebGpuFail`).
- **What the browser does (measured in Chromium 159, headless, software driver, its GPU process crashed twice over the
  debugging port, 6 s apart):** the WebGPU device and the hidden WebGL context are lost in the same moment, the device
  first. After the second loss the page gets neither WebGPU (`requestAdapter` answers null) nor WebGL 2, until the first loss
  is two minutes old (120 s). A button that calls `location.reload()`, a link, a form, another address: all still refused. The
  browser's own reload (F5) ended it at once.
- **What the page did:** the second loss decides for WebGL2. The next page had no WebGL 2 for the moment, and since finding 1346
  that means "a browser without WebGL 2": the panel read "WebGL 2, the other way to draw the game, is not available here … allow
  WebGL in the browser's settings", and the decision was deleted. 96 s later the page started again on WebGPU, with the card
  that had just been lost twice.
- **In a browser that has no WebGL 2 at all:** the second loss within 30 minutes ended on a panel with a button, also in Firefox,
  which holds nothing back. And where the panel said "The game starts again by itself", it asked for WebGL 2 only, which never came.
  The log counted a step to WebGL2 that did not happen.
- **Who:** Chrome and Edge players whose card is lost twice within two minutes; everybody without WebGL 2 at a second loss.
  Live until 2026-12-22 nobody lost the card twice. The live build 8093645c does not have it (1346 is newer).
  **Severity:** high for them, rare.
- **Fix (OT3-2886, page only):**
  - A tab that had WebGL 2 before remembers it. Refused later, it is only held back: the panel says so, the change to WebGL2 is
    kept, and it happens by itself when the browser gives WebGL 2 again.
  - The panel says that F5 goes on at once. "Try again" does not in Chromium (finding 822 believed it did).
  - Without WebGL 2 a lost card, a full card or a hang is WebGPU again without a click. The limit of four reloads in ten
    minutes (finding 1313) ends that for a card that goes on dying.
  - The panel asks for WebGPU as well as for WebGL 2.
  - After five minutes without an answer the panel stops promising and says to open the browser again. The five minutes are
    counted in questions, so a sleeping laptop does not use them up.
  - Second part (review): where the server's switch keeps WebGPU off, the panel does not ask for WebGPU. It worked there, so the
    page reloaded itself three times and stood on the same panel again.
- **Proof:** `server/test/gpulostwalk1675.test.ts` (three of five failed first). `server/test/gpulostwalk.ts` runs the real page code over
  as many page loads as it takes, in a made-up browser that does what was measured. Not run with the game itself.
