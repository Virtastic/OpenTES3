# 1666: a machine that hides its GPU's name got every new look, even where the browser refused it WebGPU

- **Where:** `play/index.html`, `omwGpuClass` and `omwTierGpuCap`. Page only. **Ticket:** OT3-2929.
- **What:** some browsers hide the name of the graphics chip. The page then "keeps today's tier", by its memory. That was right while high
  was light. Since the looks of 9 and 10 December became the default, high also means ambient occlusion, god rays, haze, richer
  materials, generated maps and a view of 24,576 instead of 16,384. None of them is on in the live build.
- **Who:** live, 13 to 22 December, one such machine played the real game on WebGL 2 because its browser had no WebGPU adapter
  to give. In its slow windows a frame took about 47 ms and the main thread 9: **the GPU is the limit**, so each look would have
  made it slower. Shorter views had not helped it. Snapdragon laptops (Adreno X1-45, 8 pages, none of them played far) had no class
  either.
- **Severity:** high for them, few machines.
- **Fix:** a hidden name **and** no WebGPU adapter: the view and the shadows of the live build, without those looks. The other pages of that
  week without an adapter were mostly Intel HD 400 to 4600, a GTS 450, an R3 and software renderers, so it is a fair sign of an old or
  weak GPU. A hidden name with WebGPU keeps everything (live: 60 fps for hours). Adreno and Mali count as integrated. `?igpucap=0` lifts both.
- **What it costs:** a strong machine with a hidden name and no WebGPU keeps the live picture instead of the new one.
- **Proof:** `server/test/gpu-class.test.ts`, "finding 1666", the page's own settings block for the same browser with and without an
  adapter. Not run on such a machine.
- **Open:** a named card that is too slow for its pixels gets no such help: nothing lowers the looks or the resolution while playing (OT3-1127).
