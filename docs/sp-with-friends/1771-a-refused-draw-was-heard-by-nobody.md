# 1771: A draw that WebGL2 refuses was heard by nobody

- **Where:** `play/index.html` (GLREFUSED, the frame pump, the telemetry), `wasm-build/gpu-modes.mjs` and `mp-harness.mjs`, `deploy/mp-health.py`.
- **What:** in sunless weather WebGL2 refused every draw that takes shadows (OT3-2909): no ground, houses or people. The live telemetry said
  `gpuErr=0`, scenario s1481 took six outdoor pictures, five of them of nothing, and went on.
- **Who:** everybody on WebGL2. The live build 8093645c has the fault: our own proof run of it on 5 December printed the browser's message in the log
  tails of two failed scenarios. **Severity:** high.
- **Where the message got lost** (tried in Chromium 159, SwiftShader and Arc):
  1. The browser writes it into its own log. A page's console never has it, so nothing of ours on the page could see it.
  2. `gpuErr` was raised only by the WebGPU engine's callback.
  3. The harness did receive it (CDP `Log.entryAdded`) and kept it in memory. It printed it only in the log tail after a FAIL and judged nothing by it.
  4. After 256 messages of any kind the browser stops writing for that context, so harmless ones can hide it. `getError` still answers then.
- **Fix, page (OT3-2913):** one `getError` before a frame each 5 s. The error stays set until it is read, so every refused draw in between is heard,
  whatever the weather or the cell did. Looks that found one are counted in `gpuErr`; the engine's own questions are counted too. The first find
  looks closer once, at 24 draws of the next frame, and writes one line, also in single player:
  `[gl] refused: 0x502, 20 of 24 draws looked at, first drawElements 0x502 shadow=1, 1000 draws a frame, look 22`.
- **Cost:** a look waits for the browser's GPU process. Arc: 2 ms in the median, 11 ms at most with 1,000 draws a frame. SwiftShader, far behind its
  queue: 44 ms and 135 ms. After a look of over 8 ms the next comes 30 s later. The closer look: 24 and 38 ms, once, and again after 10 minutes at the earliest.
- **Fix, harness:** a refused draw on WebGL2, or a WebGPU error without a ticket, fails the scenario (`export const allowGpuErrors = '<why>'`
  for the four that break the graphics on purpose). So do three outdoor pictures in a row whose middle is one flat colour (`allowFlatPictures`).
  Honest flat ones do not count: indoors, a menu, ash, blight, blizzard, in the water, looking up or down, the loading screen.
  `HARNESS_GPU_ERRORS=note` only prints both; that is no gate evidence.
- **The limit for flat** comes from pictures: s1481 on WebGL2 has a range of 2 to 20 of 255 where it shows nothing, and at least 38 in the honest pictures
  looked at, moonless nights and storms included (one night picture 27, with its own lower limit in the dark).
- **Not covered:** a scenario that takes no pictures and whose page dies before its next look; thick fog three times in a row could be called flat.
- **Proof:** `glrefused1771.test.ts`; the page's block in a real Chromium with the real fault, on both drivers: 0 finds in 20 healthy looks, then found at the
  next look. The harness rules were tried on the browser's real messages and on s1481's measurements, not in a harness run. **Page and harness.**

## Signs in the live log (13 to 22 December, counts only)

The log has no weather and its `draws=` counts refused draws too, so it cannot show the fault itself. A window with people drawn and none of
their shadows (`actorShadowDraws=0`) outdoors is one in which the fault can be:

| | WebGL2 | WebGPU |
|---|---|---|
| sessions with telemetry that drew people outdoors | 12 | 26 |
| seconds outdoors without shadows | 345 | 7,950 |
| sessions that ended outdoors without shadows | 8 | 6 |
| of these, within 70 s after the shadows went | 7 | 2 |

So most WebGL2 sessions ended soon after the shadows went. It is a sign, not a proof: the 12 sessions come from two network addresses, and night has no
shadows either. 128 page starts chose WebGL2 in that time; only these 12 have telemetry from the world.
