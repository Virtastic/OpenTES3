# 1820: Firefox died at the first key in the world, on the test display only

**Who is affected:** nobody who plays. Every harness run in Firefox that captures the mouse (s98, s80, firefox-walk).

**What was seen.** Firefox 162.0.2 in the game on the laptop's test display (weston without a screen, WebGPU on the CPU): the
start is fine, the world is shown, the walk key goes down, and the whole browser is gone. Twice on 1152f3dc7 on 2026-12-23
(03:37 and 03:41 UTC, no dump), and at the first try on 60271e3a (15:19 UTC, with a dump). More than 15 starts without a key lived.

**Cause.** The dump: signal 11 at address 0 in `libgdk-3.so.0+0x73a39` (GTK 3.24.52), main thread of the parent process, called
from `libxul.so+0x8e318c6`. The machine code around that address calls, one after the other, `gdk_display_get_default`,
`gdk_display_get_device_manager`, `gdk_device_manager_get_client_pointer` and `gdk_wayland_device_get_wl_pointer`: that is
Firefox's `nsWindowWayland::LockNativePointer()` (its own texts stand in the same function). GTK takes the first device of its list without looking whether there is one. weston without a
screen offers no input device, so the list is empty. The game captures the mouse at the first key or click in the world.

It is not the sound, the graphics driver, the first full frame or the game's own code, which had been suspected. The two crashes
without a dump looked the same; that they had the same cause is not proven.

**Fix.** `wasm-build/firefox-cdp.mjs` (`NO_MOUSE`) puts its own mouse capture into every page before the page's scripts: it needs a
key or a click first, as in Firefox, and says `pointerlockchange`, but never asks the browser. So Firefox's own mouse capture is NOT
tested in the harness. Somebody with a mouse has to try that once: click into the game, look around, Esc.

**Proof.** A page of a few lines, without the game and without a running sound, in the same Firefox on the same display, in a tab
with the focus: a key that captures the mouse killed the browser 3 times of 3, each time at `libgdk-3.so.0+0x73a39`; with the
page's own mouse capture it lived 3 times of 3 and the page was told that it has the mouse. The same key without mouse capture:
lived 3 of 3 (in a tab without the focus). `server/test/firefoxcdp.test.ts` holds the page's side and that it is there in every
tab. In the whole game on 65b8c54f, same display, WebGPU on the CPU (2026-12-23, 20:03 to 20:56 UTC): six starts with the walk key, all
lived and went on drawing for about 35 s after it; a seventh was killed for memory while it loaded and says nothing.

**Open.** GTK and Firefox could both check for the empty list. Reporting that to them is the maintainer's choice.
