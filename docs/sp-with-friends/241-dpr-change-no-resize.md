# 241: moving the window to a monitor with another scale keeps the old canvas pixel count

- **Where:** `play/index.html`, the canvas sizing (resize handler).
- **What:** dragging the window from a 100% monitor to a 150%/200% one (or back) changes
  `devicePixelRatio` but not the CSS size, and browsers fire no `resize` for it. The canvas stayed
  at the old monitor's density: soft on the denser screen, twice the pixels for nothing on the other.
- **Reproduce:** a laptop panel at 150% beside an external screen at 100%; move the browser window across.
- **Who:** the player only (graphics, frame time). Desktop assumption broken: SDL on a desktop gets a
  display-change event; the page did not listen for one.
- **Severity:** low.
- **Root cause:** only `resize` drove the canvas size.
- **Fix (OT3-1703):** `omwWatchDpr()` arms a one-shot `matchMedia('(resolution: Xdppx)')` query,
  re-armed at each change, and dispatches `resize`, so the same debounced path (render size, SSAA,
  GUI scale) runs.
- **Proof:** `server/test/dprwatchpage.test.ts` (fails before). Page only, ships with the engine image.
