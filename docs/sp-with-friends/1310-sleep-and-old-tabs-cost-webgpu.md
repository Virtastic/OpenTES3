# 1310: a computer that slept, or a tab open for days, ended on WebGL2

- **Where:** `play/index.html` (`omwGpuLostPlan`, `omwGpuFailVerdict`, `omwWebGpuDeviceLost`, `gpuAway`).
- **What:** a lost WebGPU device reloads the page into WebGPU, once per 30 minutes and three times per tab.
  - The three were counted for the life of the tab, so the fourth loss in a week was WebGL2.
  - A loss while the tab was hidden or the computer slept counted like one in play: two sleeps within half an hour
    were WebGL2.
  - A second loss within two minutes of a start was held against the browser for 14 days even when nothing
    named a hang. A graphics driver being installed resets the card twice in a row.
- **Who:** laptops, long sessions, driver updates. Not seen in the live log; read from the code, then shown by the test.
- **Severity:** medium: the picture comes back, but by the other renderer, at worst for two weeks.
- **Fix (OT3-2437, page only):** losses more than 30 minutes apart are separate events, without a limit. A loss
  while hidden, or within a minute of waking (a one-second timer that took 20 s or more), may come three times
  within the gap if the game had run for two minutes. Early losses that name no hang need a second visit
  before they are remembered. The log line says `away` for an excused one.
- **Proof:** `server/test/gpuladder.test.ts`, `gpuloss.test.ts` (failed first). Not run on a machine that slept.
