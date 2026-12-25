# 1774: a graphics card lost because its memory ran out came back with the same graphics, and was lost again

- **Where:** `play/index.html` (`omwGpuLostPlan`).
- **What:** another game starts and takes the card's memory. The browser may then take the WebGPU device away, with the reason in the message: `E_OUTOFMEMORY`
  (Windows), `VK_ERROR_OUT_OF_DEVICE_MEMORY` (Linux), "Not enough memory left" (Firefox). The page did not read it. Two minutes or more after the start it
  came back exactly as heavy as before; only a second loss made it lighter. In Chromium a second loss within two minutes means that the
  browser holds the card back for up to two minutes (finding 1675). The loss also counted against the card (finding 267).
- **Who:** players short of graphics memory. Not in the live log of 13 days (5 losses: 3 hangs, 1 refused start, 1 canvas size). **Severity:** medium, rare.
- **Fix (OT3-3033, page only):** a loss that names the memory is treated like a target or a texture that did not fit: lighter at once, and never remembered against
  the card. With the tab hidden it comes back as it was, as for every loss nobody saw.
- **Proof:** `server/test/gpuloss.test.ts` (failed first). The messages are the drivers' and browsers' own words, not provoked here.
