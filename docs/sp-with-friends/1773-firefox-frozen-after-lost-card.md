# 1773: Firefox showed a frozen picture for good after a lost graphics card, reload or not

- **Where:** `play/index.html` (`GPURELOAD`, `omwGpuOverlay`), new `play/gpu-back.html`, `deploy/Caddyfile`, `play/server.py`, `Dockerfile`.
- **What the player sees:** the picture stops. No panel, no loading screen, no game, for as long as the tab is open. Behind it the page does all it should: it hangs
  up (the character leaves the world, or stays its 15 s after a wound), reloads after 1.5 s and starts the engine. The engine draws once per animation
  frame and gets none, so by the code the game never joins; it does when the tab is put behind another one, where a timer drives it, and stands
  in the world unseen when the player comes back to the same frozen picture. F5 does not help; closing the tab does.
- **How measured:** Firefox 161 on Linux, a real card (Intel Arc), both drawn by the card in a display of its own and headless, with the page's own blocks and
  a small stand-in for the engine (no game). `device.destroy()` while it draws: 57 animation frames in that second, 0 from then on; after the
  reload 2, then 0 for 20 s, with the socket open. Screenshots show the last frame before the loss.
- **Root cause, as far as it can be seen from outside:** when a frame is drawn on a device that is gone already, Firefox goes on waiting for it, and the
  tab shows nothing newer. (No frame after the loss, no freeze.) A page cannot know of the loss before it draws that frame. A reload
  keeps the tab's place in the browser's compositor, and with it the wait.

| tried after the loss | next page |
|---|---|
| `location.reload()`, F5, the same address again | frozen |
| `unconfigure()`, canvas made small, hidden or removed | frozen |
| another address on this site, page kept for "back" | drawn |
| the same from a page with an `unload` listener, or with that cache off | frozen |
| by way of a page without `Cross-Origin-Opener-Policy` | drawn, in every case |

- **Who:** players in Firefox with WebGPU (its default here) whose device is lost in play. In 13 days of the live log there are 5 lost devices in 661 page starts on
  WebGPU, none of them seen to be Firefox; the live version also reloads and has the same fault. **Severity:** high for them, rare.
- **Fix (OT3-3032, page and web server, no engine code):** in Firefox, after a loss on WebGPU, the page goes to `gpu-back.html` instead of reloading, and that leads straight
  back to the same address. It is the one page served without the opener policy, so the browser gives the tab a new place, there and back. The
  tab's memory (`sessionStorage`) comes along, so the ladder of finding 1311 counts as before. The player's own F5 goes the same way. A server without that page:
  a reload as before. Chromium is unchanged.
- **Proof:** `server/test/firefoxfrozen1773.test.ts` and the Firefox walks of `gpulostwalk1675.test.ts` (failed first). In the same Firefox with the mended page: 2.1 s after the loss it
  draws again at 60 frames, on WebGPU, after an early F5 and on WebGL2 as the last step.
- **Not proven:** a loss made by the driver itself (it cannot be made in Firefox here without hanging the card), Firefox on Windows and macOS, and the whole game. The header rule of
  the Caddyfile was read, not run: after the deploy `/gpu-back.html` must answer without `Cross-Origin-Opener-Policy` and `/index.html` with it. `deploy/mp-health.py --probe` says so when it does not.
- **Left:** the 1.5 to 2.5 s until the page goes, and where it waits for the player (a fifth loss in ten minutes), Firefox still shows the frozen picture instead of the panel; F5 goes on.
