# 1318: a window moved to a monitor of another scale kept the old monitor's picture size

- **Where:** `play/index.html` (`omwWatchDpr`).
- **What:** finding 241 watches the pixel ratio with a media query. In Chromium 159 the ratio and the query's answer
  changed, and neither `change` nor `resize` was sent until the window's size changed as well. The picture kept the pixel
  count of the old monitor: soft on the denser one, up to four times the work for nothing on the other.
- **How to reproduce:** CDP `Emulation.setDeviceMetricsOverride` with the same width and height and another
  `deviceScaleFactor`. With the engine (hotfix 13's): 1280x720 at 150% and back to 100% left the canvas at 1920x1080.
- **Who:** laptops with a second monitor. **Severity:** low. Only shown with the browser's device emulation; whether
  a real move between two monitors sends the event was not tried.
- **Fix (OT3-2524, page only):** the ratio is also compared once a second; one change is told once.
- **Proof:** `server/test/dprwatchpage.test.ts` (failed first). With the fix the same steps in Chromium end
  at 1280x720.
