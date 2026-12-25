# WebGPU CPU-side memory: texture copies (K1 for WebGPU) and buffer arenas by tier

> **Rebuild (pass 328): unchanged in step 1.** The new path uses today's arenas and textures, so nothing is held twice. Freed picture copies (`?wgunref=1`) must stay readable for part material's arrays in step 2.
>
> **Pass 321: every `usedMb` figure here is wrong** (the counter only drifts down; finding 424, OT3-1819). Drop
> the "Typical usedMb" column and the percentages below; the texture sizes stand (estimates). K1 is built, off by default:
> OT3-1653, `?wgunref=1`, with `unrefMb=` counting the freed bytes. See [`used-memory-rebase.md`](used-memory-rebase.md).

Pass 311 (2026-12-13, head `6660c19f7`), OT3-1065, notes only. INDEX top 5 item 5 (the K1/arenas half; the water
sky-only RTT half is OT3-1692). Builds on `memory-budget.md` (K1, pass 191/193) and `webgpu-memory-and-rt-failures.md`
(pass 309). Code read only; no run, no bake.

## Summary

- **(a) Texture copies are the real wasm-heap cost on WebGPU.** OpenMW keeps every decoded `osg::Image` alive
  (`openmw/apps/openmw/engine.cpp:1037`, `setUnRefImageDataAfterApply(false)`), and the WebGPU bridge *needs* that:
  it reads the image bytes when it records a texture, not when GL applies it. Freeing them takes a WebGPU-side release
  after the scene's own upload, not the GL flag. Estimated saving: **80-200 MB of wasm heap with S3TC/BC textures,
  300-450 MB on a non-BC adapter**, on every tier (the same textures load on every tier).
- **(b) Correction to pass 309: the 256 MiB arenas are not wasm heap.** They are GPU buffers
  (`wgpu_scene.cpp:867-869`), they start at 16 / 4 / 1 MiB (vertex / uint16 index / uint32 index) and double on demand;
  256 MiB is only the cap (`maxBufferSize`). No CPU mirror exists: growth is a GPU `copyBufferToBuffer`
  (`arenaAlloc`, `wgpu_scene.cpp:1287-1319`). So "arenas by tier" saves **0 MB of wasm heap**. What it can save is GPU
  memory and the transient growth spike (old + new buffer alive until the frame's submit: 128 + 256 = 384 MiB for one
  frame at the last doubling). Re-ranked as P3: cap low tier at 128 MiB and grow by 1.5x near the cap, only if a low-tier
  `[gpu] ... arena grown to 256 MiB` line or an RT OOM (pass 309 ladder) shows up in the field.

## (a) Where the CPU copy is held and who reads it

| Holder / reader | Where | Needs the bytes after the first upload? |
|---|---|---|
| `osg::Image` ref from the texture | `ImageManager` cache + `osg::Texture::_images`; kept because of `engine.cpp:1037` | holder |
| WebGPU bridge `textureSource()` | `wasm-build/webgpu/osg/osg_wgpu_bridge.cpp:556-640`; `fillLayer()` stores **raw pointers** into `img->data()` in `TextureSource::layers` | only at (re)record time, but the pointers dangle if the image is freed while the entry lives |
| Scene upload `uploadLayer()` | `wgpu_scene.cpp:1992-2030`: BC native, or decode to RGBA8 (`convertToRgba8`) and CPU box-filter mips from level 0 (`plan.generateMips`) | yes, during upload only: missing-mip regen is done here on the CPU, from the same bytes, in the same call |
| Re-upload on version change | `wgpu_scene.cpp:2050-2053` (`version`/size mismatch) | yes, but a version change means the image was replaced or modified, so new bytes exist anyway |
| Re-upload after eviction | `Scene::forgetObject` (`wgpu_scene.cpp:5625-5631`) drops the GPU texture when OSG deletes the `osg::Texture` (observer) | no: the texture object is gone too; a re-load goes through ImageManager and decodes again |
| GL path's hidden apply | the WebGPU build still runs a hidden GL context; with unref on, OSG frees the image there **before** WebGPU records (bridge comment at `osg_wgpu_bridge.cpp:620-629`, OT3-248: counted as missing, blank) | this is why the SceneManager flag (pass 193 `K1-unref-image.diff`) is GL2-only |
| Render-target mip regen | `Scene::generateMips` (`wgpu_scene.cpp:4409`) is GPU-side (`encodeMipmaps`) for RTTs | no CPU copy |
| Readback (`wg_readback.cpp`, `wg_readpixels.cpp`, bridge 1954-2052) | render targets / screenshots / local map into their own `osg::Image` | no: they write their own images, which set unref false already (localmap.cpp:703) |
| Device loss | `omw_webgpu.cpp:265` -> page `omwWebGpuDeviceLost` (`play/index.html:2621`) -> `omwWebGpuFail('device-lost')`: the tab falls back / reloads; no in-tab re-upload | no |
| State sharing (the engine.cpp:1037 comment) | a cached image shared by a later StateSet / `osg::Texture` created after the first one was uploaded | **yes**: a second `osg::Texture` on the same image would find no bytes. This is the main risk |
| Sky mask / MyGUI dynamic / fog of war | `sky.cpp:397`, `myguitexture.cpp:155-157`, `localmap.cpp:703` set unref false explicitly | yes (CPU writes): must stay excluded |

## (a) Design: release after the WebGPU upload, keyed by the image, safely

1. **Where:** in `Scene` after `uploadLayer()` succeeds for every layer of a non-RTT texture (`wgpu_scene.cpp:2160-2165`),
   report "uploaded" back to the bridge (new hook `omw::wg::osgbridge::textureUploaded(id)`). The bridge, not the scene,
   owns OSG objects; it does the release.
2. **What is released:** not `tex->setImage(nullptr)` (that changes the stamp and triggers a re-record as a render
   target). Instead, the bridge calls `img->setData(nullptr, osg::Image::NO_DELETE)` after taking ownership of the
   buffer and freeing it, *only* when all of: the image's ref count says the ImageManager cache and this one texture are
   the only holders (`referenceCount() <= 2`), `getDataVariance() != DYNAMIC`, the texture's own
   `getUnRefImageDataAfterApply()` was not explicitly set false (sky mask, MyGUI dynamic, fog of war, local map), and the
   image is not in the engine's CPU-read list (terrain blendmaps are generated per chunk and single-use: fine).
   Simpler first cut: release only images reached through `ImageManager::getImage` (world textures from BSA/loose DDS),
   by a flag the ImageManager sets on them; everything else untouched.
3. **Keep the stamp stable:** the stamp hashes the image pointer and `getModifiedCount()` (`osg_wgpu_bridge.cpp:563-564`);
   `setData` bumps the modified count via `dirty()` only if called; use the overload path that does not dirty, or store a
   `released` bit in `TextureEntry` and skip the stamp's count term for released images. Clear `TextureSource::layers`
   (the raw pointers) at the same time so nothing can dangle.
4. **Shared image, second texture:** the bridge's `!first->data()` branch would treat it as an RTT. Add a branch before
   it: image present, data null, `released` bit set -> **reload the image from the VFS once** (ImageManager knows the
   file name; `first->getFileName()`), upload, release again; log `[gpu] k1 reload <name>` and count it. With the
   `referenceCount()` guard in step 2 this should be rare; the counter proves it.
5. **Cache interaction:** ImageManager's cache keeps the hollow `osg::Image` (header only, tens of bytes). On cache
   expiry it goes; a later load decodes afresh. Do not hand a hollow image from the cache to the GL2 path: K1-for-WebGPU
   is compiled/enabled only when the renderer is WebGPU (`__omwRenderer.chosen === 'webgpu'`), and a WebGPU -> WebGL2
   fallback happens by reload, so the two never share a heap.
6. **Switch:** `?wgunref=0|1` and `[renderer] webgpuUnrefImages` on `/worlds` (default off in the first bake, on after
   the proof). Low tier first if the proof is marginal.

### (a) Saving per tier (estimate)

The decoded-texture share of `usedMb` from `memory-budget.md` (live `usedMb` 456-651; textures 80-200 MB with BC, the
rest heap/ESM/meshes/physics). WebGPU additionally holds the RGBA8 scratch (`rgba`/`next`) only during an upload.

| Tier | Typical usedMb (WebGPU, Balmora/Vivec) | Texture copies (BC adapter) | Non-BC adapter (RGBA decode, DXT kept as source) | After K1-WebGPU |
|---|---|---|---|---|
| low (iGPU, 4-8 GB) | 450-550 | 80-120 MB | n/a (low iGPUs report BC on desktop) | -80..-120 MB (~18-22%) |
| mid | 500-600 | 100-160 MB | 150-250 MB | -100..-160 MB |
| high (distant objects, more cells cached) | 550-650+ | 140-200 MB | 300-450 MB (Android/ARM, no BC) | -140..-200 MB |

Note the source stays DXT on a non-BC adapter (the decode is per upload), so the saving there is the DXT bytes, not
the RGBA; the larger number is from texture replacer packs (uncompressed TGA/PNG sources). Measure: `[mem]` usedMb/peak
before/after at s1280 stops, same bake, `?wgunref=0/1`, plus the reload counter.

### (a) Risks

- **Blank texture** if a released image is needed by a second texture and the reload branch is missing or fails
  (OT3-248 class). Mitigation: step 4 + counter; s1280 + interior/exterior scenario with zero `missingTextures`.
- **Hitch** if reloads are frequent (decode on the frame). Gate: reload count ~0 over s1280.
- **Dangling pointers** in `TextureSource::layers` (use-after-free, wasm does not trap): clear them in the same step.
- **Lua / scripts reading textures** (none known in mp Lua; MWSE-style not present). **Multiplayer:** none (client-only).
- **Peer:** headless, no textures; unaffected.
- **Rebake:** yes (engine C++ + bridge). No new assets, no licensing.

## (b) Arenas by tier: what is actually there

- `GpuArena` initial/max: vertex 16 -> 256 MiB, index16 4 -> 256, index32 1 -> 256 (`wgpu_scene.cpp:867-869`);
  rings: uniform 4 -> 64 MiB, vertex ring 4 -> 128 MiB (`:841-843`). All GPU buffers; the CPU side is only the
  allocator's free map (`wg_arena.hpp`, a few KB).
- Growth doubles (`grownCapacity`, `wg_arena.hpp:197-208`); the retired buffer lives until `retireArenas()` after the
  frame's submit, so the peak at a doubling is 1.5x the new size for that frame.
- A geometry over a quarter of the cap gets its own buffer (`fitsArena`), so a smaller cap does not fail, it only
  moves big meshes to their own buffers (more set* calls, OT3-1020's win shrinks).
- `maxBufferSize < 256 MiB` adapters: `max` should be `min(256 MiB, device.limits.maxBufferSize)` (pass 309 already
  flagged; confirm `a.max` is clamped at device creation; the literal is a constant today).

Proposal (P3, small): low tier `max` = 128 MiB for the vertex arena and 64 MiB for index arenas, growth 1.5x once above
64 MiB; clamp all to the device limit. Saving: 0 wasm; up to ~130-190 MB of GPU memory at the cap and the 384 MiB
transient avoided, only if a low-tier session ever reaches the cap (check the field logs for `arena grown to 256 MiB`
before doing it). Risk: more own-buffer draws on low (CPU cost per draw, ~0.5 us each).

## Priority and plan

1. **K1-WebGPU (P1, 1-2 days, rebake):** steps 1-6 above, flag off by default, proof = s1280 `[mem]` A/B + zero
   `missingTextures` + reload counter ~0, one lane on the Arc. Then default on for WebGPU.
2. **Clamp arena max to `maxBufferSize` (P2, trivial, rebake):** correctness on small-limit adapters.
3. **Arenas by tier (P3):** only on field evidence.
4. Follow-up idea (P3, not designed): geometry arrays are also kept CPU-side after the arena upload; rig/morph, picking
   and bounds read them, so a release there is far riskier; not proposed.
