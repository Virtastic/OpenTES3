# 240: a window resize silently drops the player's antialiasing

- **Where:** `play/index.html`, the canvas sizing (boot IIFE, `resize` handler, `__omwSetSSAA`).
- **What:** the boot sized the canvas at native x the SSAA factor (Options > Antialiasing, `?ss=`),
  but the live resize handler recomputed it at native only. `window.__ssaaCurrent` kept the old
  factor, so re-picking the same antialiasing in Options returned early and did nothing.
- **Reproduce:** set Antialiasing to 2x (4 samples), press F11 or zoom the browser (Ctrl +/-):
  edges are jagged again; picking 2x again does not bring it back until another value is picked.
- **Who:** the player only (graphics); the friend sees nothing. Desktop assumption broken: a desktop
  game keeps its AA across a window mode change; in the browser F11/zoom/snap are everyday.
- **Severity:** low.
- **Root cause:** three copies of the size formula; the resize copy left the factor out.
- **Fix (OT3-1698):** one page function `omwRenderSize()` used by the resize (and updating
  `__baseScale`/`__ssaaCurrent`); the wanted factor is kept in `window.__ssaaWanted`.
- **Proof:** `server/test/resizessaapage.test.ts` (fails before). Ships with the engine image
  (page only, no wasm change).
