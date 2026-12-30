# 2794: alone on the high tier, the paths of the places left behind may fill about 600 MB

- **Where:** `play/index.html`, the settings the page writes for the engine (`max nav mesh tiles cache size`).
- **What:** in single player the browser moves the people itself and builds their paths. It keeps those of the places behind the player in a cache. [1040](1040-online-browser-builds-navmesh.md) gave the low tier 32 MB and mid 64 and left
  high at the engine's 256. The cache counts 1 MB for every 2.4 it really holds, so that is about 600 MB, and the browser never gets it back. Chrome says 8 GB for every computer from 8 GB up (newer ones say 16 and 32), so an
  8 GB laptop is on high.
- **How much, by reckoning:** 1.7 MB a cell and body size (1040, measured on the host); a runner crosses about 130 cells an hour: 230 to 680 MB an hour with one to three sizes, full after one to three hours of new country. Nobody has measured it in a browser.
- **What the player notices:** nothing at first, then a laptop that swaps, then a tab the browser ends.
- **Who:** single player, high tier. Online the browser builds no paths (1040).
- **Severity:** high on an 8 GB laptop in a long sitting, none in a short one.
- **Fix (OT3-3799, page only, not for 1 January):** high gets 64 MB as mid does (about 150 really), unless the browser says 16 GB or more. The price: a place seen long ago is built again in the background when the player comes back, as on mid today.
- **Proof:** `server/test/webgfxsettings.test.ts`, not run. `s2485` measures it, on the release and on a tree with the mend.
