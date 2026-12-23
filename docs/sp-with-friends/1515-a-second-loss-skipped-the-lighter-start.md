# 1515: a second lost graphics card within half an hour went to WebGL2 without trying lighter graphics

- **Where:** `play/index.html` (`omwGpuLostPlan`, `retryCount`, `gpuBroken`).
- **What:** a card lost after a long good run starts WebGPU again as it was. A second loss within 30 minutes with
  the player at the keyboard went straight to WebGL2. The lighter WebGPU settings (shadow maps halved, three
  quarters of the width and height drawn) were tried only after a hang by name, a loss in the first two minutes
  or a full card, so a player whom they might have helped never got them.
- **Who:** a player whose card or driver gives up twice in an evening. **Severity:** medium.
- **How found:** by reading the way down (table in finding 1311); not seen live.
- **Reproduce:** `server/test/gpuladder.test.ts` (1310), or call `omwWebGpuDeviceLost` twice on a page that
  has run longer than two minutes.
- **Fix (OT3-2760, page only):** the tab remembers whether a lighter start was tried. If not, the second loss
  starts WebGPU lighter; the next one goes on with WebGL2. The same for a hang without a word (finding 1319),
  whose first restart may have been another fault's. A refused pipeline and an error burst keep their order:
  lighter graphics cannot cure them. Three starts within the gap at most, and never more than four reloads
  in ten minutes (finding 1313).
- **Proof:** `gpuloss.test.ts`, `gpuladder.test.ts` (failed first); s1613 leg 2 asks for the new order (not
  run since the change).
