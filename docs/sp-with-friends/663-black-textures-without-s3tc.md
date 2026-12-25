# 663: every texture black on a GPU without S3TC

- **Where:** `openmw/components/resource/imagemanager.cpp`, `s3tcdecode.cpp`; `play/index.html` (`omwGlS3tc`).
- **What:** Morrowind's textures are S3TC (DXT). Most phones and small ARM boards, and some browsers, do not
  take that format. WebGPU is refused there for the same reason, so they run on WebGL2, where every such
  upload fails. The engine has a software decoder but never used it: the OSG patch reports S3TC as present on
  every WebGL2 context. The page's check looked for any compressed format, and these GPUs list others.
- **What the player sees:** a black world, with nothing to explain it.
- **Live, 2026-12-10..22:** 45 of 1010 sessions fell back with `missing-feature:texture-compression-bc`: 40 ARM
  Mali, 1 Adreno, 4 that name no GPU (Brave). All were in the free demo or the menu; at least 15 drew a
  frame. That their textures were black is from the code; no such player's screen was seen.
- **Reproduce:** `server/test/nos3tc.test.ts`. The harness's software renderer has no S3TC either.
- **Who:** 4.5% of sessions. **Severity:** high for them.
- **Fix:** the page asks the context for the extension itself. Without it, the engine decodes each texture
  once at load, and WebGL2 builds the mipmaps. A texture over 1024 texels a side is decoded from a smaller
  stored level: decoded textures take 4 to 8 times the memory. The panel "Your browser is hiding a graphics
  feature" is gone, since what it said is no longer true. The page's line about formats now reaches the
  server log.
- **Proof:** four tests failed first. The decoder itself is OT3-1070's. Not run in a browser. Needs an engine
  rebake. OT3-1151. Proof run: any scenario with `HARNESS_GPU=0` and WebGL2, before and after.
- **Left (OT3-2037):** WebGPU could run on these GPUs: its bridge can decode too, but that has never run in a
  browser, so the page and the engine still require the format. `?wgnobc=1` hides it from the engine, so the
  decoder can be run on any GPU: boot `?renderer=webgpu&wgnobc=1`, compare the picture, measure the GPU memory on
  the Seyda Neen walk, then make the format optional in both places (`docs/WEBGPU.md`).

**Game proof:** s2148 (not run by the harness yet). Its steps ran on 2026-12-22 in headless Chromium in software, with the engine of e737b7183 and
the S3TC extension hidden: no upload in that format, and the ground before the start has its textures. With the decoder switched off, 2,039
uploads were refused and 86% of that ground was black.
