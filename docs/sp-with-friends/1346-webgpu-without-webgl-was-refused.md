# 1346: a browser with WebGPU and without WebGL 2 was told "Graphics are turned off in this browser"

- **Where:** `play/index.html` (`GLCHECK`, `omwSelectRenderer`, `omwRouteGlContext`, new `omwGlStandIn`), `server/src/net/http.ts`.
- **What:** the page asked for WebGL 2 before anything else and refused without it, also when WebGPU, the default, would have
  drawn the game.
- **Who:** somebody who switched WebGL off (`webgl.disabled` in Firefox) or whose browser holds WebGL back for the driver.
  Measured in Firefox 162 on Linux: with `webgl.disabled` it still gives a WebGPU adapter and a device.
  Live from 2026-12-01 to 12-23: 4 refusals from 3 addresses (one Firefox on Windows, Chrome on a Mac and on Linux), against
  about 1,650 starts. None of the three ever got in. Whether they had WebGPU is not in the log. **Severity:** high for them, rare.
- **What the engine needs WebGL 2 for under WebGPU:** OSG and SDL make a hidden context, ask its limits and extensions and link
  programs on it. No picture comes from it: since OT3-920 uploads, draws and clears on it are skipped anyway.
- **Fix (OT3-2839, page; one word in the server's list of reasons):**
  - Without WebGL 2 the page asks for WebGPU first and refuses only when that fails too. The server's switch (`webgpu = "off"`) still holds.
  - The hidden canvas then gives a stand-in: limits of a desktop card, the extensions the engine looks for, and program links made
    from the shader text. It draws nothing.
  - If WebGPU stops there is nothing to change over to: a panel says so, and "Try again" is WebGPU again, not 30 minutes of refusal.
    The 14 days a failure is remembered do not apply to such a browser.
  - The live count says `boot to=webgpu why=no-webgl2`.
- **Proof:** `nogl1346.test.ts` (seven of its tests failed first). One of them goes through every call the built engine makes and
  needs `play/openmw.js`; it was run once against the build `1152f3dc7`. In a real Firefox 162 with `webgl.disabled`, that build with
  this page, single player, WebGPU on a software driver: Seyda Neen looks the same as with WebGL on. Not run on a real graphics card.
- **Follow-up (page):** the stand-in read a shader text again for every program, about 14 ms each in play. One walk over the text now, and
  its answer is kept: over the 1,344 programs of the shader corpus every answer is the same, 3.1 ms a program instead of 19.7 (same busy machine).
- **Left:** a browser where WebGL is only held back for a moment now starts at once on WebGPU too (finding 822 made it wait).
