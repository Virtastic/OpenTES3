# WebGPU: opt-in renderer work (WG3-WG16), after the spike (WG1) and decision (WG2)

## 2026-11-13: reopened as an opt-in track (OT3-245..OT3-258)

The WG2 decision below (stay on WebGL2) still holds for what players get. The maintainer reopened
the module as an **opt-in track that can never change default behaviour**: it was
written on `ot3-webgpu-wave` and integrated onto `OpenTES3` on 2026-11-15 because every piece is
behind the opt-in (`OMW_WEBGPU=1` bake, `?renderer=webgpu` page); the default engine and page are
unchanged, so it costs the playtest head nothing. None of it is proven until an `OMW_WEBGPU=1` bake.

The rules this work keeps:

- **WebGL2 is the default and stays shipped.** A boot with no opt-in does exactly what it did:
  no adapter probe, no new log line, no new telemetry field, the engine script is appended
  synchronously, OSG draws on `#canvas`.
- **The default bake is byte-for-byte unchanged.** WebGPU code is compiled and linked only with
  `OMW_WEBGPU=1` (`wasm-build/link-openmw.sh`); with it unset the link line gains no argument
  (`server/test/webgpu-build.test.ts` runs the exact expansion). `deploy/build-prod.sh` never
  passes the flag.
- **Opt-in only**: `?renderer=webgpu` (support, QA, harness), the saved setting
  (`omwSetRenderer('webgpu')`, the Settings tab's Renderer row), or the server's per-browser
  policy (`[renderer]`, ships opt-in with no family; WG16 below).

### Status per ticket

| ticket | | status | where |
|---|---|---|---|
| OT3-245 | WG3 build | **done, baked 2026-11-23** (`morrowind:webgpu` at 8530ee0d: compiles and links with emdawnwebgpu v20260423.175430 on emsdk 6.0.1, MEMORY64 + pthreads + wasm exceptions) | `OMW_WEBGPU=1`: link-openmw.sh, Dockerfile `ARG OMW_WEBGPU=0` (local bake command below) |
| OT3-246 | WG4 device bring-up | **compiled and linked 2026-11-23, boot not yet run** | `wasm-build/webgpu/omw_webgpu.cpp` (syntax-checked against webgpu-headers only) |
| OT3-247 | WG5 shaders | **run: 105/105 sources translate + validate, 68 programs match, sidecars written** (host permutations; no browser capture yet) | `wasm-build/webgpu/{wgsl-bake,wgsl-prep,permutations}.mjs`, `tools/shader_expand.cpp`, `fetch-shader-tools.sh` (below) |
| OT3-248 | WG6 core scene | **baked and run: s988-vista (retail Seyda Neen, low + high) PASSES on WebGPU at 17eabffd on the Arc, no WGSL miss.** Textures (2026-11-23): RGB DXT1 native when scanned opaque, BC without mips native, RGBX alpha, 16-bit DDS, per-frame pipeline count. 2026-11-28 (unbaked): depth-stencil sampling views in the depth format (the 17eabffd capture lost 42-59 frames to invalid command buffers), groundcover instancing (divisor arrays per instance, stride-0 per-draw/constant inputs), s988 fails a WebGPU client on a WebGPU validation error. Left: run the walk at night and in an interior (s992-webgpu-walk, OT3-966, written 2026-11-28); host-tested, em++ syntax-checked | `wasm-build/webgpu/{scene_logic,wgpu_scene}.{hpp,cpp}`, `webgpu/osg/osg_wgpu_bridge.cpp`; host test `webgpu/test/scene_logic_test.cpp` |
| OT3-249 | WG7 sky/weather | **written on the WG6 path, unbaked** (2026-11-27: sun flash/glare occlusion queries, osgParticle parity, weather-particle permutations; 2026-11-30: the acceptance scenario s1000-webgpu-sky-weather written, never run); host-tested, em++ syntax-checked | particles and sun queries in `webgpu/osg/osg_wgpu_bridge.cpp` (`recordParticles`, `recordQuery`), query sets in `webgpu/wgpu_scene.cpp`, `particleAxes`/`occlusionGrid`/`OcclusionBook` in `scene_logic` (host-tested), `permutations.mjs` weather entries |
| OT3-250 | WG8 water | **written on the WG6 path, unbaked** (2026-11-27: the bake emits the `.clip` vertex variants, the ripple WGSL validates with naga; 2026-11-30: the dock/interior acceptance scenario s1001-webgpu-water written, never run) | RTT passes + clip mode in `webgpu/wgpu_scene.cpp`, ripples in `webgpu/osg/osg_wgpu_bridge.cpp`, hand WGSL `webgpu/wgsl/templates/core/ripples_*.comp.wgsl`, clip variants `wgsl-prep.mjs` `clipDistancesVariant`; tests `server/test/webgpu-wgsl.test.ts` (OT3-250) |
| OT3-251 | WG9 shadows | **wired on the WG6 path, unbaked** (2026-11-24: cascades as layers of one depth32float 2D array per view, sidecar-driven depth + comparison binding, fake/fallback maps lit; 2026-11-28 record: the scene follows the engine's reverse-Z per draw (OT3-922), shadow maps standard Z, bias parity by analysis; 2026-11-30: the shimmer/acne/memory acceptance scenario s1002-webgpu-shadows written, never run); host-tested, em++ syntax-checked | `wasm-build/webgpu/wg_shadows.{hpp,cpp}`, "shadows" block of `webgpu/wgpu_scene.cpp`, `shadowCompare` in the bridge; host test `webgpu/test/wg_shadows_test.cpp` |
| OT3-920 | hidden GL goes quiet | **written, unbaked** (2026-11-24: while WebGPU runs, the hidden WebGL2 context shrinks every RTT/texture/renderbuffer to 1x1 and skips uploads, VBO data, draws and clears; section below); host-tested, em++ syntax-checked | `wasm-build/webgpu/wg_glquiet.{hpp,cpp}`, two calls in `omw_webgpu.cpp`; tests `webgpu/test/wg_glquiet_test.cpp`, `server/test/webgpu-glquiet.test.ts` |
| OT3-252 | WG10 post-processing | **wired on the WG6 path, unbaked (2026-11-24)**: the scene renders into the post targets, the omwfx chain records as WebGPU passes with the WG5 modules, copy fallback, MSAA + post, live HUD toggles; normals not available (reason below); 2026-11-28: the MSAA depth resolve keeps the nearest sample under the engine's reverse-Z (`planPostScene`) | `wasm-build/webgpu/wg_post.{hpp,cpp}`, bridge `recordPostCanvas`/`recordPostPass`/`beginPostScene`, `wgpu_scene.cpp` `beginPostScenePass`/`postTexture`, `wgsl-prep.mjs` clipFlip; host tests `webgpu/test/wg_post_test.cpp`, `server/test/webgpu-wgsl.test.ts` |
| OT3-253 | WG11 GUI and maps | **wired on the WG6 path, unbaked** (MyGUI batches, in-place fog upload, overlay viewports, `projectionMatrix` remap; 2026-11-27: mouse input, pointer lock and resizes on the WebGPU canvas, page `omwRouteGlContext`; global-map cpuCopy readback left for WG12) | `wasm-build/webgpu/wg_gui.{hpp,cpp}`, `play/index.html` `omwRouteGlContext`, `openmw/components/myguiplatform/myguiwebgpu.hpp` + the `OMW_WEBGPU` tail of `myguirendermanager.cpp`, bridge `recordGuiBatch`, hand WGSL `webgpu/wgsl/templates/compatibility/gui.*.wgsl`; host tests `webgpu/test/{wg_gui,scene_logic}_test.cpp`, `server/test/webgpu-build.test.ts` |
| OT3-254 | WG12 readback | **F12 + thumbnails wired (glReadPixels interposer + warm grabs; 2026-11-27: thumbnails from a pre-GUI grab, the global map cpuCopy read back from the overlay texture), unbaked** | `wasm-build/webgpu/wg_readback.{hpp,cpp}`, `wg_readpixels.cpp`, bridge `isReadbackCallback`/`watchCpuCopy`/`recordGuiBatch`, `wgpu_scene.cpp` `preGuiPoint`/`readAfterPass`; host test `webgpu/test/wg_readback_test.cpp`, `server/test/webgpu-logic.test.ts` |
| OT3-255 | WG13 selection/fallback/device loss | **done** (unit-tested; needs a browser run). 2026-11-27: any failure while running (device lost, an error burst, a failed engine start) reloads the tab onto WebGL2 | `play/index.html` `/*RENDERER*/`, `/*RENDERER_BOOT*/`, `omw_webgpu.cpp` page hooks; `server/test/renderer-select.test.ts` |
| OT3-256 | WG14 harness modes | **flags verified on the Arc (probe); `HARNESS_RENDERER=webgl2\|webgpu\|both`, per-client renderer, what ran reported; no scenario yet** | `wasm-build/gpu-modes.mjs`, mp-harness/smoke, run-harness `HARNESS_RENDERER`, Dockerfile.harness-peer `WEBGPU` |
| OT3-257 | WG15 measure | **s989 written (frame time, load, memory, visual parity, JSON report), no numbers yet** | s989-renderer-ab.mjs, `wasm-build/{image-diff,gpu-memory,renderer-ab}.mjs`, perf-ab.mjs fields, `wasm-build/perf-table.mjs` |
| OT3-258 | WG16 rollout | **built 2026-11-27** (server `[renderer]` + `webgpu-off` kill switch on GET /worlds, page cache + re-read, Settings "Renderer" row); no flip: ships opt-in, WebGL2 default | `server/src/config.ts`, `gateway/directory.ts`, `play/index.html`, `play/launcher.html`, `deploy/mp-health.py`; tests `renderer-select`, `renderer-rollout`, `chooser`, `mphealth` |
| OT3-960 | WebGPU on the real GPU | **written, unbaked (2026-11-28)**: a software/fallback adapter is "no WebGPU" (page probe and engine), adapter in telemetry/Settings/harness, `HARNESS_GPU=intel` requires Intel, s989 reports CPU per process and GPU busy (section "OT3-960" under WG13); host-tested, em++ syntax-checked | `play/index.html` `OMW_SOFTWARE_ADAPTER`/`omwGpuFallbackForced`/`omwWebGpuEngineAdapter`, `wasm-build/webgpu/wg_adapter.hpp` + `omw_webgpu.cpp` `onAdapter`, `gpu-modes.mjs` `rendererVerdict`, run-harness `HARNESS_GPU_VENDOR`, `gpu-memory.mjs` `chromeCpuSnapshot`/`cpuUsage`, `deploy/mp-health.py`; tests `renderer-select`, `webgpu-harness`, `harness-gpu`, `webgpu-measure`, `mphealth`, `webgpu/test/wg_adapter_test.cpp` |
| OT3-959 | alpha of formats without one | **written, unbaked (2026-11-28)**: every texture or render target whose GL internal format has no alpha samples alpha 1 (section "Formats without alpha" under WG6); host-tested, em++ syntax-checked | `glFormatSamplesOpaqueAlpha`/`forcesOpaqueAlpha`/`targetWriteMask` in `scene_logic`, `clearOpaque`/`beginPass`/pipeline `writeMask`/`uploadLayer` in `wgpu_scene.cpp`, `uploadInternalFormat` in the bridge; host test `webgpu/test/scene_logic_test.cpp`, `server/test/webgpu-logic.test.ts` |
| OT3-983 | CPU cost of the recording | **partly baked (a34be416 on b7c67860: 1.4-2.1x WebGL2, ~20% less per draw); OSG state calls into the quiet hidden GL, attribute casts, lazy matrices and unread vertex slots cut 2026-11-30 (5e0d6f72), then OSG's map searches per uniform ask and state read, deferred texture binds, the pipeline key's allocation and the per-draw attribute list (2026-11-30, second round), unbaked; render bundles judged not to fit yet (section "OT3-983"); round 3 (OT3-1017, 2026-11-30, unbaked): the scene pass's encoder calls recorded in wasm and replayed by one JS call per pass (`?wgbatch=0` for the direct calls), persistent uniform slots, bundles and further skipping evaluated with numbers (section "OT3-1017")**; first round 2026-11-28: the 833e1eaf exteriors cost 3-7x WebGL2 on the Arc (s992 balmora-port p50 194 vs 26 ms at 2785 draws, the engine's frame time tracking it): uniforms asked by name ~66 times per draw, log lines built per miss, per-draw layout/key rebuilds, redundant encoder calls, every bind group dropped on a texture release. Fixed by name ids, lazy logs, cached layouts, a pass state cache, block reuse and targeted bind-group purges; the `[gpu] perf` line measures it (section "OT3-983" under WG6); host-tested, em++ syntax-checked | `wasm-build/webgpu/wg_perf.hpp`, `wg_glquiet.hpp`/`.cpp` (`QuietExtensions`, the native state calls), `wgpu_scene.cpp` (`bindResources`, `draw`, `pipelineFor`, `purgeReleasedViews`), the bridge's `StateInputs::uniformId` and `Recorder::record`; tests `webgpu/test/wg_perf_test.cpp`, `server/test/webgpu-perf.test.ts` |
| OT3-1020 | geometry arenas, recorded frame split | **written, unbaked (2026-11-30)**: static vertices and index lists sub-allocated in shared arenas bound once per pass (firstIndex/baseVertex), frees held until the submit, GPU-copy growth, `?wgarena=0` A/B; the perf line splits the recorded frame (`gatherMs`, `bindMs`, `replayMs`); group 0 once per pass judged not worth a WG5 layout change (0.2 us a draw); expected ~1 ms a frame at balmora-street, not parity: the gap is wasm CPU in `Scene::draw` and the gathering (section "OT3-1020"); host-tested, em++ syntax-checked | `wasm-build/webgpu/wg_arena.hpp`, `wgpu_scene.cpp` (`GpuArena`, `arenaAlloc`, `retireArenas`, `Scene::draw`, `indicesFor`), `wg_perf.hpp` (`FramePerf`), the bridge's `recordGeometry`; tests `webgpu/test/wg_arena_test.cpp`, `server/test/webgpu-perf.test.ts` |
| OT3-1023 | per-draw wasm CPU after OT3-1020 | **written, unbaked (2026-11-30)**: uniform block members planned once per program and written straight into the program's mirror (`wg_uniforms.hpp`: no scratch block, no scalar-by-scalar pack, no full-block memcmp; same bytes, same reuse verdict), one draw in eight timed (`DrawTimeSampler`; five performance.now() a draw before), a per-group bind-group memo, flat defaults, a sampler memo, a cursor-written pipeline key, and in the bridge a recent-slot watch, a texture-record memo and a translation-free normal-matrix memo. Measured with `tools/scene-bench` (the real Scene::draw in V8 over a Balmora-like frame): 6.1-7.2 to 3.7-4.3 us a draw (~-43%); expected balmora-street frameMs ~22-23 ms, frame p50 ~38-39 ms against WebGL2's 29.9: **not parity**, the rest is OSG's own traversal and the per-draw uniform blocks (section "OT3-1023"); host-tested, em++ built (scene) and syntax-checked (bridge) | `wasm-build/webgpu/wg_uniforms.hpp`, `wg_perf.hpp` (`DrawTimeSampler`), `wgpu_scene.cpp` (`bindResources`, `Scene::draw`, `defaultTexture`, `samplerFor`), `scene_logic.cpp` (`encodeInto`), the bridge's `ForgetObserver::watch`, `textureSource`, `StateInputs::builtin`; tests `webgpu/test/wg_uniforms_test.cpp`, `wg_perf_test.cpp`, `scene_logic_test.cpp`, `server/test/webgpu-perf.test.ts`; `tools/scene-bench/` |
| OT3-1025 | the rest of the gap to WebGL2 after OT3-1023 | **written, unbaked (2026-11-30)**: value tokens on uniform answers (a block member answered with its last write's token is neither compared nor copied), one batched ask per block (`DrawInputs::uniformsId`), the bridge keeping a block's answers while no non-builtin glUniform* was applied (the quiet stubs count them, `wg_glquiet.hpp` `gUniformApplies`; only the builtin matrices, projectionMatrix and the unanswered asked again), bind group entries built only for a new group, an empty unit's sampler found once. Measured with `tools/scene-bench` (same uniform bytes: a checksum of every buffer write): OT3-1023's frame 4.0-4.5 to 3.6-4.1 us a draw (~-10%), the same frame with the real game's block reuse (`BENCH_LIGHT_RUN=8 BENCH_ORIENTATIONS=1`) 3.6-4.0 to 2.3-2.6 (~-35%); expected balmora-street frame p50 ~36-37.5 ms against WebGL2's 29.9: **~1.2x, not parity**; (a) a per-draw block measured: no wasm CPU gain, half the uniform bytes, not done (section "OT3-1025"); host-tested, bench-built (scene) and em++ syntax-checked (bridge) | `wgpu_scene.hpp` (`UniformValue::token`, `UniformAsk`, `UniformBatchMemo`, `DrawInputs::uniformsId`), `wgpu_scene.cpp` (`listBlock`, `bindResources`, `groupEntries`, `Program::unboundSampler`), `wg_uniforms.hpp` (`sameToken`, `writeAnswer`), `wg_perf.hpp` (`SourceToken`, `newValueToken`, `OwnerSlots::of/in`, `same=`/`kept=`), `wg_glquiet.hpp` (`UniformNoop`, `gUniformApplies`, `gBuiltinUniformData`), the bridge's `StateInputs::uniformsId`, `slotUniform`, `registerBuiltinUniforms`; tests `webgpu/test/wg_uniforms_test.cpp`, `wg_perf_test.cpp`, `wg_glquiet_test.cpp`, `server/test/webgpu-perf.test.ts`; `tools/scene-bench/` (checksum, reuse knobs) |
| OT3-1029 | round 6: OSG's draw traversal and the bridge, measured with the real OSG | **written, unbaked (2026-12-01)**: a new bench, `tools/osg-bench` (the real OSG of deps/wasm64, the real bridge, quiet layer and scene in V8 over a Balmora-like SceneView frame: everything frameMs holds), put the rest at ~10-11 us a draw: Scene::draw ~5.5-6, OSG's traversal ~3 (State::applyUniformList and PerContextProgram::apply's map searches the largest single cost), the gathering ~0.9, the submit ~0.7. Done: the bridge's own leaf (`WgRenderLeaf`: no builtin matrix uniforms, OSG's State::apply with each uniform applied through a per-(program, name id) slot, names matched by id, `?wgleaf=0` for OSG's), a kept batch re-asking only the locations the leaf applied since (kept= 5306 to 32440 a frame), `setLeaf` without re-referencing, a 4096-slot watch memo. Measured: -14..17% a draw (game-like 10.2 to 8.6 us median), the same writeBuffer checksum; expected balmora-street p50 ~33-34.5 ms against WebGL2's 29.9: **~1.1-1.15x, not parity** (section "OT3-1029"); host-tested, em++ built (bridge with the OpenMW headers, scene) | `wasm-build/webgpu/wg_leaf.hpp`, the bridge's `WgRenderLeaf`, `FastState`, `RecordingCullVisitor::reset`, `StateInputs::uniformsId`; `wgpu_scene.hpp` (`UniformBatchMemo::location`), `wg_perf.hpp` (`gFastLeaves`, `leaves=`); tests `webgpu/test/wg_leaf_test.cpp`, `server/test/webgpu-perf.test.ts`; `tools/osg-bench/` |
| OT3-1029 | round 7: texture groups, uniform traffic, the measuring scenarios | **written, unbaked (2026-12-01)**: texture groups kept by the sources on their units (`TextureBindMemo`, texMemo=), kept batches refreshed in apply order and gone through sparsely (sparse=), the matrices and the light list in uniform blocks of their own shared by both stages (`wgsl-prep.mjs SHARED_BLOCKS`: ~71% fewer uniform bytes a frame), faster map hashes, a 65536-slot watch memo; s1000/s1001 log the frame p50 ratio per pair. osg-bench on today's shaders: 9.85 -> 8.70 us a draw median (-12%; min -17%), submit 1.09 -> 0.34; expected balmora-street p50 ~32-33.5 ms vs WebGL2 29.9: **~1.07-1.12x, not parity** (section "OT3-1029", round 7) | `wg_perf.hpp` (`TextureBindMemo`, `wordHash`), `wg_leaf.hpp` (`LocationIndex`, `refreshApplied`), `wgpu_scene.cpp/.hpp`, the bridge's `uniformsId`, `wgsl-prep.mjs`; `tools/osg-bench/reflect-{lb32,shared}`, `BENCH_CMDSUM`; `_webgpuab.mjs`, `webgpu-accept-sky.mjs speedSummary`; tests `wg_perf_test`, `wg_leaf_test`, `webgpu-perf`, `webgpu-wgsl`, `webgpu-accept-sky` |
| OT3-1162 | OSG reference counts: wasm atomics, not a pthread mutex (both renderers) | **written, needs a deps rebuild (2026-12-01)**: OpenThreads' atomics test only failed to *run* (emsdk's node 22 refuses emscripten 6.0.1's output), so OpenThreads fell back to `_OPENTHREADS_ATOMIC_USE_MUTEX` and every `ref()/unref()` took a mutex; `build-osg.sh` now passes the GCC builtins' result and refuses a staged Config that says MUTEX. osg-bench with OSG built that way: cull -48%, OSG's own leaf traversal -0.67 us a draw (WebGL2's share), WebGPU frame -0.8 us a draw; same checksums (section "OT3-1029", round 8) | `wasm-build/build-osg.sh`, `build-deps.sh`; test `server/test/osg-atomics.test.ts`; deps rebuild + both engine images |
| OT3-1029 | round 8: apply records, the matrix block without a batch, draw records | **written, unbaked (2026-12-01)**: a kept batch answers the locations the WebGPU leaf applied from the leaf's record of the apply (`LocationGenerations::appliedAt`, applied=), the per-draw matrix block comes from `DrawInputs::drawMatrices` (direct=), each geometry keeps its draw record (modules, program, buffers read, pipelines, index lists; `VertexBuf::DrawRecord`, records=), the projectionMatrix remap has a float-keyed front memo; osg-bench gives each reflection its own GLSL. Byte-identical on all three reflection sets. osg-bench: 7.11 -> 5.83 us a draw median with OT3-1162 (-18%); expected balmora-street p50 ~26-26.6 ms: **~0.87-0.89x today's WebGL2 (29.9), ~0.95-0.97x WebGL2 once it has OT3-1162 too (~27.4): parity, not yet 0.9x** (section "OT3-1029", round 8) | `wg_leaf.hpp` (`Applied`, `appliedAt`), the bridge's `uniformsId`, `valuesOf`, `drawMatrices`, `ProjectionUniformFront`; `wgpu_scene.hpp` (`DrawMatrices`), `wgpu_scene.cpp` (`DrawRecord`, `matchRecord`, `recordSlot`, `recordEpoch`), `scene_logic.hpp` (`sameGlState`); tests `wg_leaf_test`, `scene_logic_test`, `wg_perf_test`, `webgpu-perf` |
| OT3-1029 | round 9: block slices by content, deferred miss counts, projectionMatrix kept | **written, unbaked (2026-12-01)**: a uniform block binds a slice of the frame whose members were written from the same sources (`BlockSliceCache`, `UniformValue::source/version`: the material blocks of a material drawn again, the light list shared by every program of a run; slices=, uniformKiB 2551 -> 490 a frame), a block's unused names and a kept texture group's notes counted per draw and added per name, OpenMW's projectionMatrix kept in a batch of the same clip convention; perf line sameGraph=/sameMesh= (instancing's share, for s992). Same block contents on all three reflection sets (`-DOMW_WGPU_BLOCK_SUM`). osg-bench: 5.50 / 5.81 -> 4.90 / 5.25 us a draw (min / median, -11% / -10%); expected balmora-street p50 ~24.8-25.5 ms: **~0.90-0.93x WebGL2 with OT3-1162 (~27.4)**, at the 0.9x target on the min, short of it on the median (section "OT3-1029", round 9) | `wg_perf.hpp` (`ValueIdent`, `identShare`, `BlockSliceCache`), `wgpu_scene.hpp` (`UniformValue::source`, `UniformBatchMemo::convention`), `wgpu_scene.cpp` (`noteIdent`, `flushUnused`, `flushTextureNotes`), the bridge's `lookup`, `uniformsId`, `askedEveryDraw`, `WgRenderLeaf::render`; tests `wg_perf_test`, `scene_logic_test`, `webgpu-perf` |
| OT3-1029 | round 10: the browser's frame measured, the A/B failures | **measured (2026-12-01)**: `wasm-build/frame-profile.mjs` (`HARNESS_WG_PROFILE`): the engine's frame is the page's main thread flat out on both renderers (no GPU or present wait); unprofiled, street / east-up: cull 7.4-9, rest 10-12.5 on both, draw WebGL2 12.3 / 14.4 vs WebGPU frameMs 14.7 / 18.7 (8.3 vs 7.0 us a draw): 1.06-1.12x. 0.9x needs WebGPU's draw <= 9.3 / 10.9 ms (-37-42%): a retained draw per unchanged leaf, not more trimming (section "OT3-1029", round 10). Fixed: no disableNormals on web particle keys (the ash storm's; needs the bake's wgsl/out), the rain key check (keys compiled before the state), s1001's cabin poses, chargen-deck's rule | `wasm-build/frame-profile.mjs`, `_webgpuab.mjs`, `mp-harness.mjs` (`browserCdp`), `run-harness.sh`; `permutations.mjs`, `webgpu-accept-sky.mjs`; tests `frame-profile`, `webgpu-accept-sky` |
| OT3-1029 | round 11: kept draws (step 1 of round 10's plan) | **written, unbaked (2026-12-01)**: an unchanged leaf's draw is drawn again from its last full draw's record. Checked without applying anything: chain structure, moved levels found again by name, textures, geometry stamp. Objects held, OSG's apply owed to the next full leaf, the program's applies replayed. Same block contents and draws checksums keep off/on on every bench scenario and base/head on all three reflection sets. osg-bench: static 5.26 -> 3.13 us a draw (-40%), frame uniforms moving -23%, plus new light lists -10%. Expected **~0.94-0.98x** WebGL2 on the street, 0.86x where only the camera moves: **not 0.9x**. Bundles and more need the frame uniforms in a block of their own (a WGSL change). Section "OT3-1029", round 11 | `wg_keep.hpp`, the bridge's `keepDraw`, `completeKeep`, `KeepSlot`, `WgRenderLeaf::render`; `wgpu_scene.hpp` (`KeptDraw`), `wgpu_scene.cpp` (`recordKeptBlock`, `Scene::drawKept`, `bindGroupFor`); osg-bench change options; tests `wg_keep_test` (ASan/UBSan), `webgpu-perf`, `webgpu-logic` |
| OT3-1029 | round 12: the frame uniforms in one block (binding 4) | **written, unbaked (2026-12-01)**: wgsl-prep FRAME_BLOCK (sun, fog, projection, view and shadow matrices, near/far, screen...: 512 bytes, one layout for every program, pads unreflected), so a material block holds only its material's values (objects.vert 416 -> 80, objects.frag 256 -> 96). The bake checks every block against naga's struct and both stages alike (checkBlocks); host corpus 240/240 + 62 clip variants, 189 programs. Same named checksum on the old and new layouts in every bench scenario; keep off/on and base/head the same. osg-bench: frame uniforms moving 3.56 -> 3.35 us a draw (-6%), game-like -7%, light lists -2%, static unchanged. Expected **~0.93-0.97x** WebGL2 on the street: **not 0.9x**. Left: the bridge carries the frame sources per record (a per-pass memo was tried, no gain), then bundles (a persistent block arena). Section "OT3-1029", round 12 | `wgsl-prep.mjs` (`FRAME_BLOCK`, `frameBlockOf`), `wgsl-bake.mjs` (`checkBlocks`), osg-bench `reflect-frame`, `frame-reflect.mjs`, named checksum (`wg_perf.hpp` `namedMember`); tests `webgpu-wgsl`, `webgpu-perf`, `wg_keep_test` |
| OT3-1029 | round 13: shared frame and light-list blocks for kept draws | **written, unbaked (2026-12-01)**: a kept draw's frame block (binding 4) and light-list block (binding 3) are shared by every record reading them from the same uniforms at the same chain levels (`wg_keep.hpp Shared`, the scene's `KeptShared`). Shared sources leave each record's level loop, are synced once when their levels move, and bind one slice a frame and value change. A light list's block follows OpenMW's new StateSet each frame once for all its draws. A record that finds its block already read on other StateSets in the pass moves to the block of its own (`rejoinShared`: found by key, or a copy synced to them). Same block, named and draws checksums as base on reflect-frame and reflect-shared in all 11 scenarios, keep off = on, same kept counts. osg-bench: frame uniforms moving -10%, game-like -10..13%, plus new light lists -15%, static and keep-off unchanged. Expected **~0.89-0.92x** WebGL2 on the street. Section "OT3-1029", round 13 | `wg_keep.hpp` (`Shared`, `sync`, `Record::current`), `wgpu_scene.hpp/.cpp` (`KeptShared`, `shareKept`, `drawKept`), the bridge's `shareKeptBlocks`, `rejoinShared`, `KeepOps::syncShared`, `sweepSharedBlocks`; tests `wg_keep_test` (ASan/UBSan), `webgpu-perf` |

### WG3 decision: one dual-renderer engine, not two artifacts

`OMW_WEBGPU=1` bakes ONE engine that carries both renderers and runs WebGL2 unless the page
starts WebGPU. Why: the page can only learn whether an engine has WebGPU after instantiation
(`Module._omw_webgpu_start` exists), and `onRuntimeInitialized` is the one hook that runs after
that and before `main()` creates the GL context, so no stamp, marker file or second download path
is needed; harness and deploy copy one set of files as today. Cost: the emdawnwebgpu JS glue and
the WebGPU code ride in that engine's download. **Size delta (2026-11-23, 8530ee0d vs the default 871d1e5d engine):** `openmw.wasm` 34,235,420 -> 34,405,748 bytes
(+170 KB raw, +37 KB brotli: 5,706,366 -> 5,743,660), `openmw.js` 380,961 -> 437,996 (+57 KB raw, +9 KB brotli).
About +46 KB on the wire for the dual-renderer engine. The playtest
and prod images are never baked with the flag, so players pay nothing.

### WG4 bring-up: how the first WebGPU engine runs

1. Page decides WebGPU (WG13) and loads the engine as usual.
2. `onRuntimeInitialized` -> `omwRendererEngineReady(Module)`: engine has no
   `_omw_webgpu_start` -> fall back (reason `engine-without-webgpu`). Otherwise it creates a
   hidden `#canvas-gl-bringup` and makes `#canvas`'s `getContext('webgl2'|'webgl')` return that
   canvas's context (`omwRouteGlContext`, OT3-253), keeps `specialHTMLTargets['#canvas']` (which
   the WebGPU bake exports) on the visible `#canvas`, marks it `data-omw-surface="webgpu"` and
   calls `_omw_webgpu_start()`.
3. The engine requests an adapter (high-performance, compatible with the surface) and a device
   with the required + present optional features, logs `[gpu] adapter: vendor/arch (device;
   description)` and `[gpu] features: have=.. missing=..`, configures the surface (preferred
   format, opaque, `RenderAttachment|CopySrc`) and clears/presents it on every animation frame,
   reconfiguring when the canvas size changes (resize and render-scale tiers both resize the
   canvas, so both renderers get them the same way).
4. OSG keeps drawing on WebGL2 on the hidden canvas: the game, menus and MP run; the player sees
   the WebGPU clear colour. WG6 replaces the clear with the scene.

Input and resizes (OT3-253, 2026-11-27): SDL reaches `#canvas` through one selector for its WebGL
context, its mouse/wheel/touch listeners, pointer lock, the css size it scales mouse coordinates
by and the drawing-buffer size it sets on a resize (Emscripten's `findEventTarget`:
`specialHTMLTargets`, else `querySelector`). The first bring-up pointed that selector at the
hidden GL canvas, so on WebGPU the game got no mouse input, pointer lock went to an invisible
element and a window resize never reached the WebGPU surface. Now only the context moves (the
`getContext` route above); every other `#canvas` use is the visible canvas, as on WebGL2, and the
hidden context's `webglcontextlost`/`restored` are forwarded to `#canvas`
(`server/test/renderer-select.test.ts`). The GL work on the hidden canvas (every RTT, texture and
draw) is cut by OT3-920 below once the device runs; the hidden canvas's own drawing buffer stays
at its boot size (it is never shown).

**The opt-in bake, locally** (Jenkins is retired; this is the CLAUDE.md engine command plus one
build-arg, under the same build lock and memory guard, and tagged apart so it never replaces the
default `morrowind:test`):

```
flock /tmp/omw-build.lock env DOCKER_BUILDKIT=1 docker build --network=host --build-arg CCACHE=1 \
  --build-arg TEST_HOOKS=1 --build-arg OMW_WEBGPU=1 -t morrowind:webgpu -f Dockerfile .
SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu PEER_TAG=openmw-mp:tier2 HARNESS_RENDERER=webgpu \
  SCENARIOS="<ids>" LOG=<file> bash ci/jenkins/run-harness.sh
```

`deploy/build-prod.sh` builds the WebGPU engine by itself since OT3-2124 (WebGPU is every browser's default since
2026-12-09): it bakes the shaders and passes `OMW_WEBGPU=1`; `OMW_WEBGPU=0` in its environment builds a WebGL2-only
engine on purpose. `deploy/lib/verify-images.sh` refuses an engine without the baked shaders.

**Verify at the first `OMW_WEBGPU=1` bake** (nothing here has been compiled with emdawnwebgpu):

- emdawnwebgpu builds and links with MEMORY64 + pthreads + `-fwasm-exceptions` + mimalloc on
  emsdk 6.0.1 (spike unknown 2). If not: repin in Dockerfile.builder64 and record it.
- `webgpu.h` names used: `WGPUEmscriptenSurfaceSourceCanvasHTMLSelector`, `WGPUStringView`,
  `*CallbackInfo` with `AllowSpontaneous`, `wgpuAdapterGetInfo`, `WGPUFeatureName_ClipDistances`,
  `WGPUDeviceLostReason_CallbackCancelled`.
- The `canvas[data-omw-surface="webgpu"]` selector resolves through `findCanvasEventTarget`.
- SDL's GL context really lands on the hidden canvas (`[gl] renderer:` logs once; the WebGL
  context's `.canvas` is `#canvas-gl-bringup`), the mouse moves the game camera and pointer lock
  takes `#canvas` (OT3-253), a window resize reconfigures the surface, and `EM_ASM` passes the device-lost message pointer correctly on wasm64.
- `?renderer=webgpu` in Chrome on a desktop GPU: `[renderer] webgpu`, `[gpu] adapter`,
  `[gpu] first frame presented`, main menu loop running (`window.__fps > 0`).
- `?renderer=webgpu` on the DEFAULT engine: `[renderer] webgl2 (fallback ...: engine-without-webgpu)`
  and an otherwise normal WebGL2 boot.

### OT3-920: the hidden WebGL2 context goes quiet while WebGPU runs

**Written 2026-11-24, unbaked** (`wasm-build/webgpu/wg_glquiet.{hpp,cpp}`, OMW_WEBGPU=1 only; the
default engine compiles none of it, `webgpu-build.test.ts`).

The problem. The WG6 bridge replaces only the draw call of each recorded drawable. Everything
else OSG does still reached the hidden WebGL2 context: `RenderStage::runCameraSetUp` allocated
every RTT attachment (shadow cascades, water, local map, the post-processing scene and ping-pong
targets), `Texture::apply` uploaded every game texture (WebGPU makes its own copy from the same
`osg::Image`), the incremental compile uploaded every VBO/IBO, and the drawables the bridge does
not record (composite maps, the post canvas) drew for real, plus a clear per camera. Nobody sees
any of it; the player looks at the WebGPU surface.

Where it cuts in: **the WebGL2 context object**. A native `glX` definition (the
`wg_readpixels.cpp` trick) catches only direct calls: OSG resolves `glCompressedTexImage2D`,
`glGenerateMipmap`, `glBufferData`, `glRenderbufferStorage(Multisample)`, `glBlitFramebuffer`, ...
through `osg::getGLExtensionFuncPtr` -> `eglGetProcAddress`, which in this build (no
`OSG_GL_LIBRARY_STATIC`, no `OFFSCREEN_FRAMEBUFFER`) returns `emscripten_glX` itself, past any
native override. Every path ends in `GLctx.method(...)` in library_webgl.js, so `wg_glquiet.cpp`
puts own-property wrappers on that object (an `EM_JS` body), and each wrapper asks the C++
planner (`planCall` in `wg_glquiet.hpp`, host-tested) what to do:

| GL call | while WebGPU runs | why it stays correct |
|---|---|---|
| `texImage2D/3D`, `copyTexImage2D` at level 0 | same target and internal format, **1x1** (a 2D array keeps its layer count), no data | FBOs stay complete, so OSG never takes RenderStage's FRAME_BUFFER fallback (it would rewrite the `osg::Camera` the bridge reads); `glFramebufferTextureLayer` stays valid |
| the same at level > 0 | skipped | the chain of a 1x1 base is the base |
| `texStorage2D/3D` | keeps its level count, shrinks only as far as that allows | an FBO may attach the last level (luminancecalculator.cpp). OSG does not use texture storage on WebGL2 (`isTextureStorageEnabled` needs GL 4.2 or `GL_ARB_texture_storage`) |
| `TEXTURE_3D` | unchanged | rare and small; its levels depend on depth too |
| `compressedTexImage*` (Morrowind's DXT textures) | skipped (no GL storage) | never attached, never drawn from |
| `texSubImage*`, `compressedTexSubImage*`, `copyTexSubImage*`, `generateMipmap` | skipped | nothing reads the GL copy |
| `renderbufferStorage(Multisample)` | 1x1, same format and samples | FBO completeness |
| `bufferData` on `ARRAY_BUFFER` / `ELEMENT_ARRAY_BUFFER` | empty store; `bufferSubData` on them skipped | nothing draws; UBOs and pixel pack/unpack buffers are forwarded |
| draws, `clear*`, `blitFramebuffer` | skipped | |

Shader compiles and links are cut too since OT3-2219 (`wg_gllink.hpp`): a program whose shaders are both in the
WGSL bake gets its source but is neither compiled nor linked, and OSG's questions (linked, active uniforms,
locations) are answered from the baked modules: a uniform the WGSL reads has a location, one it only declares has
none. A shader the bake lacks is compiled as before, with the other shaders of its program. `?wgrealgl=1` compiles
everything (to compare); the `[gpu] hidden GL:` line ends with `programs not linked N, linked M`.


What is **not** cut: GL state calls (`useProgram`, uniforms, binds: the bridge reads OSG's state
after it is applied), and the hidden canvas's default framebuffer: SDL and OSG take the window size and viewport from
that canvas, so it keeps the page's size (1920x1080 with `antialias` off, the web default: about
8 MiB colour + 8 MiB depth/stencil).

When: `omw::wg::quietHiddenGl()` runs at the top of the WebGPU loop's `drawFrame` (every frame,
before the scene-owns-surface early return), so it installs on the first frame at which the
device runs and the GL context exists. Textures created before that (the first menu frames) keep
their GL storage. A device loss (`onDeviceLost`) forwards every call again (`hiddenGlLoud`) until
the page's recovery reloads. A boot that did not choose WebGPU never installs anything.

**GL memory no longer allocated** (computed by `wg_glquiet_test.cpp` `tierTotals` with the same
byte rules; the engine reports the real figures in the log line below):

| | low | mid | high |
|---|---|---|---|
| shadow cascade, per shadowed view (1 cascade, `DEPTH_COMPONENT24` padded to 4 B) | 16 MiB | 64 MiB | 256 MiB |
| the same for water refraction (shadowed when `refraction scale` is 1, the default) | 16 MiB | 64 MiB | 256 MiB |
| water reflection + refraction RTTs (`rtt size` 512/1024/1024; RGBA8 + depth24 each) | 4 MiB | 16 MiB | 16 MiB |
| post-processing scene target at 1920x1080 (RGBA16F colour + depth24/stencil8; PP is on by default on web), ping-pong targets on top | ~24 MiB | ~24 MiB | ~24 MiB |
| game textures (compressed uploads), VBO/IBO data, composite maps (512x512 RGBA8 + mips = 1.3 MiB each), local map RTTs | not estimated: scene-dependent | | |
| **known part, per WebGPU run** | **~60 MiB** | **~170 MiB** | **~550 MiB** |

After: a few bytes per texture/renderbuffer, 0 for vertex data. Before this change a high-tier
WebGPU run held the shadow maps twice (GL + WebGPU), as WG9 measured.

Log lines: `[gpu] hidden GL quiet: on (frame N): ...` once, then at most every 600 frames when it
changed: `[gpu] hidden GL: kept K of A MiB (textures k/a, renderbuffers k/a, buffers k/a); skipped:
uploads U (B MiB), draws D, clears C, blits L`. Probes: `_omw_wg_glq_asked_bytes()`,
`_omw_wg_glq_kept_bytes()`, `_omw_wg_glq_draws()`.

**Verify at the first `OMW_WEBGPU=1` bake:** the quiet line appears within a few frames of
`[gpu] device ready`; on the Seyda Neen walk the `kept` figure stays under 1 MiB while `asked`
grows (high tier: at least the 256 MiB cascade per shadowed view); no `FBO setup failed` /
`RenderStage::runCameraSetUp` warnings and no WebGL errors in the console; the WebGPU picture
unchanged against a run with the wrappers off; GPU process memory (WG15 / `chrome://gpu`, task
manager) drops by about the table's figure against the previous WebGPU bake; the EM_JS calls
into `_omw_wg_glq_plan` resolve (it is `EMSCRIPTEN_KEEPALIVE`; with `OMW_CLOSURE` too).

### When a pipeline is made, and what is seen until then (findings 826-830)

- **Where it is made** (`PipelineNeed`, `scene_logic.hpp`): the interface and the world map overlay on the spot; a mesh
  this kind of pass has drawn before, and the ground, on the spot within two a frame (`kSyncPerFrame`); everything new off
  the main thread (`createRenderPipelineAsync`), left out until it lands.
- **What hides the wait:** a loading screen holds for the prepared list (OT3-1792, at most 3 s), but not the first one: the first area loads before
  the graphics device is there. At the start the page's own screen waits until the last frame left nothing out (finding 1669, at most 3 s; not
  for a new character). After a door, a journey
  or a new game the black does not lift while the last frame left something out (`mwgui/fadehold.hpp`, at most 1 s).
  Pictures that are drawn once are drawn again until they are whole (OT3-2084).
- **What is prepared:** this browser's own list (`localStorage omw.wgpu.prewarm/...`, what earlier visits drew with), and behind
  it the one a release ships (finding 830, `play/gpu-pipelines.txt`), so that a first visit has one. The page fetches the file
  beside the engine and nothing waits for it. It has a part per set of baked shaders and targets, named by the settings
  (`maps=2 pbr=1 hdr=1`: `omwGpuListVariant`); an entry whose shader this build does not have, or that the device refuses,
  is left out (an error scope keeps it from the page's fallback to WebGL2). With no list of its own the loading screen waits for
  the first 64 (`kShippedHold`), inside the same 3 s. At most 8 are in the making, 4 on the low tier, 2 once the player
  plays, and then none while a draw waits for its own. A card that is lost, or a tab that dies, while the shipped list is
  made does not get it again on that engine version (`localStorage opentes3.gpuList`).
- **No draw waits for ever:** a pipeline the browser has not answered in 600 frames is made by the draw (`PipelineWait`).
- **Recording the shipped list:** s2096 walks `wasm-build/pipeline-tour.mjs` (`S2096_FORM=short|full`) on test images, then
  `node wasm-build/webgpu/pipeline-list.mjs write`, then commit `play/gpu-pipelines.txt`. A tier not
  recorded this time keeps the part it has. The entries go by shader content, not by the engine hash: recording changes neither the engine nor the pin, and a list stays good until the shaders change.
  `pipeline-list.mjs check` (in `deploy/build-prod.sh`) says how much of it the fresh shader bake has. An empty or old list
  is a warning: the game then works as it does without one.
- **The first visit after a release that changes the shaders** is a first visit for everybody: the browser's own list goes by the
  content of all shaders together, and the browser's cache of compiled shaders by each shader. The old list is not read (its
  name holds the content) and is removed when the first new one is saved. So the shipped list has to be recorded for that
  release, from its own shaders; an old one gives little (`pipeline-list.mjs check` says how much). s2093 with `S2093_LIST=1`
  is that visit, without it the same with nothing prepared.
- **What is not hidden:** something of a new kind met on foot appears a moment late, once per browser and shader bake.
- **Off switches, to compare** (the address wins over the flag; `[gpu] new things: ...` says which 827 runs):
  `?wgappear=0` / `globalThis.__omwWgpuAppear = false`: the first two new pipelines of a frame on the spot, whatever they
  are for, as before finding 827. `?wgfadehold=0` / `globalThis.__omwFadeHold = false`: the black lifts at once, as before
  finding 829. `?wgshipped=0`: the shipped list is not fetched; `?wgprewarm=0`: nothing is prepared at all. The server's live
  kill list turns any of the first three off for every browser at its next page load: `[fx] off = ["wgappear"]`,
  `["wgfadehold"]`, `["wgshipped"]`, then a restart of the server. `["wgkeep"]` (finding 1420) is `?wgkeep=0` for everybody.
- **While the first area loads** (OT3-3339, off): with `?wgprepare=N` the page waits for the graphics device, a second at most,
  asks for N prepared shaders and then calls `main()`; the browser makes them while the area loads. Until `main()` is over the
  engine sees a device that is still on its way (`omw_webgpu_prepare`, `omw_webgpu_first_load_done`). `[boot]` gets `deviceMs`
  (the wait) and `prepared`. On for everybody: `OMW_WGPREPARE` in `play/index.html`, once a run has measured it.
- **To look at it:** `Module._omw_wgpu_picture_waiting()` is 1 when the last frame left something out;
  `_omw_wgpu_pipelines_async(0..3)`: pending, started, draws left out, failed. Scenarios s2093, s2094.
- **A hidden tab** draws one frame a second (`misc/hiddendraw.hpp`); `globalThis.__omwDrawHidden = true` draws them all.

### WG13: selection, fallback, device loss (done)

Order: `?renderer=webgl2|webgpu` > saved setting (`localStorage opentes3.renderer`) > policy
(the server's `[renderer]`, cached; WG16) > WebGL2. `?renderer=auto`
ignores the saved setting. Falls back to WebGL2 with one `[renderer] webgl2 (fallback from
webgpu, asked by <source>: <reason>)` line (err class, so it reaches /clientlog) for:
`no-navigator-gpu`, `no-adapter`, `request-adapter-threw|failed`,
`missing-feature:texture-compression-bc`, `missing-wgsl:readonly_and_readwrite_storage_textures` (finding 266: the ripples' storage-texture reads), `software-adapter` (unless forced by `?gpufallback=1`,
which the SwiftShader harness mode adds; OT3-960 below), `failed-this-tab:<why>` (below),
`engine-without-webgpu`. Required/optional features live in `OMW_GPU_FEATURES` and in
`kFeatures` of omw_webgpu.cpp; a test keeps the two equal.

**A lost device comes back on WebGPU first (OT3-1823).** `omwWebGpuDeviceLost` asks the pure
`omwGpuLostPlan`: the first loss in a tab (then at most one per 30 minutes, three per tab,
`sessionStorage opentes3.gpuRetry`) syncs saves and reloads into WebGPU, logged as `[renderer] webgpu
lost the device (...) -- reloading on webgpu`. After a hang by name, a loss within 120 s of the start or
one within 10 s of a render target that did not fit, the reload starts at R2 + R4 (`rtStart=R4`, kept 3
days; the ladder is below). A second loss within the 30 minutes does the same if no lighter start was tried
yet (finding 1515; the record's `lighter`). `Requested allocation size ... is smaller than the image requires` also
makes the canvas height a multiple of 128 for that browser (`localStorage opentes3.canvasSnap`). Only a
loss the retry did not cure goes on to `omwWebGpuFail`, and only that one can be remembered for 14 days;
one that follows an out-of-memory (`rt-oom-lost`) never is. The records (`opentes3.gpuFailed`,
`opentes3.gpuLostStrike`, and the tab's `opentes3.gpuFallback` through `opentes3.gpuTabVer`) count for the engine
version that failed only (OT3-2079, finding 821): after an update the browser tries WebGPU again.

**The GPU needs a moment after a loss (OT3-2078, finding 820).** While the browser restarts its GPU process,
`requestAdapter` answers null and `requestDevice` is refused or gives a device that is lost already. A page load
within 2 minutes of a loss (or after a start that killed the tab) therefore asks until a device really works, up to
four more times over 7.5 s (`omwWebGpuProbeBack`, `[renderer] the GPU is not back yet (<reason>): asking again in N
ms`); any other load asks once and makes no device. The engine tries a refused start four times in all, with a fresh
adapter each time (one adapter gives one device) and the last time without the optional features that have
another path (`wg_adapter.hpp startAgain`, `[gpu] start refused (...)`); only then does the page hear `start-failed`.

**Failure while running (OT3-255, 2026-11-27): one path, `omwWebGpuFail(why)`.** Every other way a
WebGPU run can break after the page chose it sends the tab back to WebGL2 without ending the game:

| why | from |
|---|---|
| `device-lost`, `rt-oom-lost` | the next loss after a lighter start: the engine's device-lost callback -> `window.omwWebGpuDeviceLost(reason, message)` (not for a deliberate destroy) |
| `gpu-errors` | the engine's uncaptured-error callback -> `window.omwWebGpuError(type, message)`; the page counts them and trips at `OMW_GPU_ERROR_LIMIT` (30 in 10 s: a pipeline or bind group that fails every frame, as bake #7's depth-stencil view did) |
| `start-failed` | omw_webgpu.cpp `fail()` (requestAdapter/requestDevice/surface/canvas/required feature failed after the page's probe said yes) -> `window.omwWebGpuStartFailed(what, detail)` |
| `start-refused` | `_omw_webgpu_start()` returned 0 |
| `software-adapter` | omw_webgpu.cpp `onAdapter`: the engine's own adapter is a software one (OT3-960) -> `window.omwWebGpuStartFailed('software-adapter', detail)` |

It marks the tab (`sessionStorage opentes3.gpuFallback = why`), syncs saves, logs `[renderer]
webgpu failed: <why> (<detail>) -- reloading on webgl2` (err, so /clientlog has it), shows the
overlay ("Graphics context lost" for a loss, "Switching graphics to WebGL2" otherwise) and reloads.
The reload decides WebGL2 at once (`failed-this-tab:<why>`, no probe) and keeps the session:
single player from the synced saves, online play through the tab's boot fragment and resume
ticket like any F5 (the server holds the character and an open trade across the reconnect,
OT3-953). Once per page. Picking a renderer in settings (`omwSetRenderer`) clears the record. A
loss still logs `[gpu] device lost (WebGPU context lost)`, and smoke.mjs now also treats
`webgpu failed` as a lost context. Before OT3-255 the first loss reloaded onto WebGPU again and
only the second fell back, and a failed engine start left `#canvas` black. Telemetry adds
`gpuErr=<n>` for opted-in boots.

**A render target the GPU cannot hold (OT3-1822).** `createTexture` never fails synchronously: an
out-of-memory gives an invalid texture and every frame that binds it is lost, which used to run into
the `gpu-errors` limit and WebGL2. `rtguard::createTarget` (wg_rtguard.cpp) makes every render target
(shadow arrays, the post targets, opaque depth, RTTs and owned depths of 1 MiB and up) inside a
validation and an out-of-memory error scope, and the canvas texture for the first two frames after a
configure (the loading screen's included). A failure calls `window.omwWebGpuRtOom`, whose pure `omwRtChoose` takes the next step:
R1 MSAA off, R2 shadow maps halved, R4 scene scale x0.75, R5 water textures halved, R6 SSAO and god
rays off, R7 scene scale x0.5, R8 HDR off (a reload, back into WebGPU), R9 shadows off, then WebGL2 for
this tab (`rt-oom`, never remembered). What the failed target is made of goes first, and further steps
are taken at once while the modelled total is over the tier's budget. The scene scale, water size and
effects go through `omw_set_rt_caps` (mwrender/webrtcaps.hpp) and are never saved as settings. The steps
are kept 3 days for the same adapter and canvas (`localStorage opentes3.gpuRtRung`; picking a renderer
clears them). `[telemetry]` has `rtOom=<n>:R<rung>:<target>` (`rtOom=0`: nothing failed) and
`rtStart=R<k>` for a boot that began lower. A canvas that itself fails is first made smaller, down to
1080p. TEST_HOOKS bakes: `?rtoomtest=PostMsaa` (any target name) answers that target's first creation
"out of memory".

**A tab that was killed says nothing (OT3-1732).** When the browser or the driver kills the tab during
a WebGPU start there is no error, no device loss and no `pagehide`. The page writes `localStorage
opentes3.gpuBootPending` just before `_omw_webgpu_start()`, refreshes it every 3 s, and removes it after
20 s in the world with 600 frames presented, on `pagehide`, and before any reload of its own. A marker
the next boot finds (at most 15 minutes old, not from a hidden tab, not another tab's that still beats)
is one silent death: the boot starts at R2 + R4 and logs `[renderer] boot-pending: ...`; if that run holds,
the steps are kept like any other (3 days). Two in a row: WebGL2 for this session only
(`failed-this-tab:boot-killed`), never in localStorage.

Render scale and tiers: unchanged code paths. The tier logic only writes engine settings, and the
render scale resizes `#canvas`, which the WebGPU surface follows each frame.

**OT3-960 (2026-11-28): WebGPU runs on the GPU or not at all.** Chrome/Dawn hands out a fallback
adapter (SwiftShader for Dawn) when the real one is blocklisted or missing; WebGPU on it draws on
the CPU, slower than WebGL2 on the GPU. Both the page's probe and the engine ask for
`powerPreference: 'high-performance'` (the engine also `forceFallbackAdapter = false`), and both
count an adapter as software, i.e. "no WebGPU", when:

- the browser says so: `adapter.info.isFallbackAdapter` (current Chrome) or
  `adapter.isFallbackAdapter` (older); in the engine emdawnwebgpu reports `adapterType == CPU`
  exactly when `info.isFallbackAdapter` is true; or
- vendor, architecture, device or description names a software rasterizer: `swiftshader`,
  `llvmpipe`, `lavapipe`, `softpipe`, `microsoft basic render`, `basic render driver` (one list in
  three places, pinned equal by `renderer-select.test.ts`: `OMW_SOFTWARE_ADAPTER` in the page,
  `kSoftwareNames` in `wasm-build/webgpu/wg_adapter.hpp`, `SOFTWARE_ADAPTER` in gpu-modes.mjs).

The page then boots WebGL2 with reason `software-adapter` (err line, so /clientlog has it). The
engine asks for its own adapter (with the canvas as `compatibleSurface`), so it checks again: a
software one is refused (`fail("software-adapter", ...)`) and the tab reloads onto WebGL2
(`failed-this-tab:software-adapter` from then on). Only `?gpufallback=1` lets WebGPU run on a
software adapter (tests and support; `window.__omwAllowSoftwareGpu` tells the engine);
`?renderer=webgpu` alone no longer does. The engine hands the adapter it got to the page
(`omwWebGpuEngineAdapter`), which replaces the probe's in the decision and logs
`[renderer] engine adapter=...` when the two differ. Reported: the `[renderer]` line carries
`adapter=<vendor/arch> device= desc= software=`; telemetry adds `adapterDesc=` and `gpuSw=<why>`;
the Settings row says "Drawing with WebGPU (experimental) on intel/gen-12hp (Intel(R) Arc(tm) A750
Graphics)" or why WebGPU did not start and on which adapter; mp-health counts the refusals by
adapter ("WebGPU refused on a software adapter") and lists adapters with their description.

### WG14: harness modes (flags verified on the Arc, no scenario run yet)

`SMOKE_GL=webgpu-gpu` (Dawn on the box's Vulkan driver) and `webgpu-swiftshader` (Chrome's bundled
SwiftShader Vulkan, CPU) in `wasm-build/gpu-modes.mjs`, used by mp-harness.mjs, smoke.mjs and
perf-ab.mjs. Every other `SMOKE_GL` value returns null there and keeps its flags. A WebGPU mode
appends `renderer=webgpu` to the game URL and mp-harness checks `window.__omwRenderer` twice
(before the engine loads and once joined): a client that fell back, or a webgpu-gpu client that
landed on a software adapter, stops the scenario with the reason and the adapter. OT3-960: only
webgpu-swiftshader also appends `gpufallback=1` (WebGPU on the CPU on purpose, a box with no GPU);
a webgpu-gpu client on SwiftShader is refused by the page and fails as "the client's WebGPU
adapter is a software one". The verdict reads the page's own software flag, the adapter's
fallback flag, its description and the engine's adapter, not only the name. `HARNESS_GPU=intel`
(or `nvidia`) passes `HARNESS_GPU_VENDOR` into the container and every WebGPU client must be on
that vendor's adapter (on the laptop: `intel/gen-12hp`, the Arc A750); auto/dri name no vendor.
Each client's line also says `gpu=<description>` (`from=engine` once the engine reported its
adapter), and `handle.renderer.adapterInfo` keeps it per client. s988 asserts it once more:
`HARNESS_RENDERER=webgpu HARNESS_GPU=intel ENGINE_TAG=morrowind:webgpu SCENARIOS="s988"` proves
WebGPU on the Arc.

`HARNESS_RENDERER=webgpu bash ci/jenkins/run-harness.sh` builds the harness image with `WEBGPU=1`
(libvulkan1, mesa-vulkan-drivers, vulkan-tools) and picks the mode from the same GPU decision as
WebGL2 sweeps (`HARNESS_GPU`): **any GPU, nvidia or the DRI render node, gets webgpu-gpu**, so the
laptop's Arc A750 runs it through Mesa's ANV with `/dev/dri` and the render/video groups passed
exactly as for `angle-gpu`; only a box with no GPU (or `HARNESS_GPU=0`) gets webgpu-swiftshader.
One `SMOKE_GL` per container (`server/test/harness-gpu.test.ts`).

**Either renderer, or both, for any scenario (2026-11-27).** `HARNESS_RENDERER=webgl2|webgpu|both`
(default webgl2). `both` builds the `WEBGPU=1` image once and runs the scenario list twice on the
same engine, a webgl2 pass (angle-gpu: ANGLE gl-egl on Mesa, the WebGL2 path every sweep measured;
the Vulkan ICDs in that image are not touched by WebGL2) then a webgpu pass, each into its own log
(`<LOG>-webgl2.log`, `<LOG>-webgpu.log`), and ends with each pass's counts and the scenarios whose
verdict differs by renderer. What really ran is reported, not assumed: every game client prints
`[harness] <client>: renderer <tag> asked=<renderer> SMOKE_GL=<mode> (engine up)` (`webgpu
adapter=intel/gen-12hp`, `webgl2`, `webgl2 fallback=<reason>`), each verdict line ends
`[renderer <tags>]`, and run-harness.sh counts the tags per pass. A client on the other renderer
fails the scenario: a WebGPU client that fell back or landed on a software adapter (as before),
and now also a WebGL2 client whose page chose WebGPU (a saved setting or a flipped policy).
`launchClient(name, params, { renderer: 'webgl2' | 'webgpu' })` puts one client on a renderer
whatever the container's mode, on the same box (`smokeGlFor`: GPU stays GPU, software stays
software); s989 uses it for its side-by-side pairs. `HARNESS_IMAGE` names the image
(default `openmw-harness-peer:local`) and `HARNESS_BUILD_IMAGE=0` runs one already built with
`WEBGPU=1` instead of rebuilding it.

```
# after an OMW_WEBGPU=1 engine bake (morrowind:webgpu) and the tier2 peer:
SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu PEER_TAG=openmw-mp:tier2 \
  HARNESS_RENDERER=both SCENARIOS="s988" LOG=<file> bash ci/jenkins/run-harness.sh
```

**Flags, measured 2026-11-23** with `wasm-build/webgpu-probe.mjs` (adapter + device, a WebGPU
canvas cleared green and read back through a 2D canvas, a WebGL2 clear read back) in the harness
image's google-chrome 158 plus Ubuntu 24.04's mesa-vulkan-drivers 25.2.8:

| mode, device | WebGPU adapter | WebGPU canvas | WebGL2 |
|---|---|---|---|
| webgpu-gpu, /dev/dri (Arc) | intel/gen-12hp, not fallback, 27 features (bc, timestamp-query, shader-f16) | presents | ANGLE (Intel, Mesa ... A750 (DG2), OpenGL ES 3.2) = the angle-gpu path |
| webgpu-gpu, no device | google/swiftshader (fallback) | does not present | llvmpipe: probe fails, harness verdict fails |
| webgpu-swiftshader, either | google/swiftshader | presents | ANGLE (Google, Vulkan 1.3.0 (SwiftShader ...)) |
| angle-gpu (WebGL2 baseline), /dev/dri | none | - | ANGLE (Intel, Mesa ... OpenGL ES 3.2) |

What the measurement changed against the first cut (copied from Dawn CI / Chrome's headless
WebGPU guidance):
- webgpu-gpu: `--enable-features=Vulkan` is what gives Dawn the real GPU (without it: SwiftShader).
  `--use-angle=vulkan` is dropped: it does work once the image has a Vulkan ICD (the CLAUDE.md
  note "no GL context" is about the WebGL2 image, which has none), but it moves WebGL2 to
  ANGLE-Vulkan, off the gl-egl path every WebGL2 sweep measured. WebGL2 now stays on gl-egl.
  `--disable-vulkan-surface` leaves the WebGPU canvas unpresented (reads back 0,0,0,0): not used.
- webgpu-swiftshader: `--use-webgpu-adapter=swiftshader` alone gets an adapter whose canvas never
  presents ("Could not find SharedImageBackingFactory ... WebgpuSwapChainTexture"); adding
  `--enable-features=Vulkan --use-vulkan=swiftshader` fixes it.

Probe before a WebGPU sweep (seconds, no scenario), in the WEBGPU=1 harness image:

```
docker run --rm --device /dev/dri --group-add $(getent group render | cut -d: -f3) \
  --group-add $(getent group video | cut -d: -f3) --user $(id -u):$(id -g) -e HOME=/tmp \
  -v $PWD:/repo --entrypoint sh openmw-harness-peer:local \
  -c 'SMOKE_GL=webgpu-gpu node wasm-build/webgpu-probe.mjs'
```

Exit 0 and one JSON line = adapter, presentation and WebGL2 all good. Left for the sweep: one
screenshot scenario green in each mode with an `OMW_WEBGPU=1` engine (acceptance). NVIDIA is
unmeasured (the retired build server); its Vulkan ICD comes from the nvidia runtime.

### WG15: measurement (s989 written, no numbers yet)

**In the harness, one bake, side by side (2026-11-27): s989-renderer-ab.** After an
`OMW_WEBGPU=1` engine bake:

```
MEASURE_ON=1 HARNESS_RENDERER=webgpu SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu PEER_TAG=openmw-mp:tier2 \
  MEASURE_MACHINE=arc-a750 SCENARIOS="s989" LOG=<file> bash ci/jenkins/run-harness.sh
```

Per scene (Seyda Neen, Balmora, Vivec by default) one retail client per renderer, one after the
other, in the same world with the clock frozen (`[time] scale = 0`): the WebGL2 client is
angle-gpu and the WebGPU one webgpu-gpu on the same GPU (`launchClient opts.renderer`), both
uncapped (`--disable-gpu-vsync --disable-frame-rate-limit`), 1280x720, `?tier=high`. It records
the boot marks (runtimeInit, firstFrame, netJoined, released) and the launch-to-Joined time;
displayed frame time (rAF deltas) and the engine's own frame time p50/p95/p99 at five fixed views
(four horizons, one down onto the ground); the JS heap (CDP), the wasm heap, the tab
(measureUserAgentSpecificMemory) and GPU memory (`wasm-build/gpu-memory.mjs`: the DRM fdinfo of
the client's GPU process, so VRAM on the Arc; the GPU process RSS where there is no DRM device);
and a PNG per view, each WebGL2/WebGPU pair scored by `wasm-build/image-diff.mjs` (SSIM of the
luma and the share of perceptually different pixels after a 2x box downscale, with a heat map).
The JSON report is `harness-out/measure-renderer-ab-<tier>.json`; its `.perf.jsonl` twin holds
perf-ab rows, so `perf-table.mjs` makes the per-machine, per-scene table from several machines'
files. Thresholds (ssim >= 0.80, <= 10 % differing pixels) are provisional until the first run.
docs/MEASUREMENTS.md has the row. OT3-960: per spot and per run it also records where the frame
time went, as numbers with no verdict: CPU time per Chrome process type (gpu-process, renderer,
browser; cores = CPU s per wall s) and per thread (`CrRendererMain` is the engine's main thread,
`CrGpuMain`/`VizCompositorThread` the GPU process's) from `/proc/<pid>/stat` and
`task/<tid>/stat`, and the share of wall time each GPU engine was busy from the GPU process's DRM
fdinfo (`drm-engine-<engine>` ns on i915/amdgpu, `drm-cycles-`/`drm-total-cycles-` on xe); the
report's `cpu` table has one row per scene and renderer. A busy render engine with idle CPU threads
reads GPU-bound, a main thread near 1.0 core reads CPU-bound. Not measured there: GPU time per
frame (no engine-side timestamp queries yet), a door's cell load, and the download delta (one dual-renderer engine; WG3 above
has it: about +46 KB brotli). perf-ab.mjs below stays for a machine without the harness (a Mac).

**Outside the harness (any machine with Chrome):**

```
PERF_MACHINE=<box> PERF_SCENE=balmora node wasm-build/perf-ab.mjs gl2 "<url>" 60 >> perf.jsonl
PERF_MACHINE=<box> PERF_SCENE=balmora SMOKE_GL=webgpu-gpu node wasm-build/perf-ab.mjs gpu "<url>" 60 >> perf.jsonl
node wasm-build/perf-table.mjs perf.jsonl 0.05
```

Each line carries the renderer the page really used (a fallback is flagged, never counted as
WebGPU), median/p99 of the 1 s engine frame-time samples and time to first frame. perf-table
takes medians per (machine, scene, renderer) and prints the table and the verdict (cells where
WebGPU is worse than tolerance, unpaired cells). Still to do: the numbers themselves -- s989 on
the laptop's Arc (integrated-class and the harness box), a desktop dGPU and perf-ab on a Mac
(Seyda Neen, Balmora, Vivec), merged with perf-table -- and GPU time via `timestamp-query`
(needs engine-side queries). The screenshot parity the ticket named for s11/s172 is s989's
fixed views instead: s11/s172 frame other players' puppets mid-walk, which never repeat
between two runs.

### WG16: rollout plan

**Built (OT3-258, 2026-11-27): the server states the rollout, the page obeys it, the player sees it.**

- **Server config `[renderer]`** (`server/config.default.toml`, `config.ts parseRenderer`, the
  dashboard's Core group): `webgpu = "off" | "opt-in" | "default"` and `webgpuFor = [families]`
  (chrome-desktop, chrome-android, edge, firefox, safari, other; anything else refuses to load).
  Ships `"opt-in"` with no family: WebGL2 is everyone's default. A change needs a server restart,
  never a rebake.
- **Live kill switch:** a file named `webgpu-off` in the shared data dir (next to config.toml,
  e.g. `/opt/opentes3-mp/data/webgpu-off`). While it exists GET /worlds says `"off"`; removing it
  restores the config. Checked per request; the gateway logs `gateway.webgpu_kill_switch` on each
  change. "off" overrules a player's saved WebGPU choice and every family default (logged as
  `disabled-by-server`); only `?renderer=webgpu` (support, QA, the harness) still asks for WebGPU.
- **Publishing:** GET /worlds carries `renderer: { webgpu, webgpuFor }` beside `maintenance` and
  `singlePlayer` (`gateway/directory.ts rendererPolicy`).
- **The page** (`play/index.html`): the chooser (`launcher.html keepRenderer`) and the engine
  page cache it in `localStorage opentes3.rendererPolicy`; the baked `OMW_RENDERER_POLICY`
  (`{"webgpu":"opt-in","webgpuFor":[]}`) is only used before the browser has heard from a server.
  A boot that would be WebGL2 decides at once from the cache (still synchronous, no probe) and
  refreshes the cache 20 s later for the next load. A boot that wants WebGPU from a saved choice
  or a family default re-reads GET /worlds while the adapter is probed (2.5 s timeout, then the
  cache stands), so a kill switch or an un-flip holds from the very next page load.
- **Settings tab, "Renderer" row** (multiplayer Social panel > Settings): Automatic / WebGL2 /
  WebGPU (experimental), what this boot draws with and why it fell back. Shown only when the
  served engine has WebGPU (`window.__omwEngineWebGpu`, set from `_omw_webgpu_start` at runtime
  init) or this boot asked for it, so the production engine (no WebGPU) shows no row. A change
  goes through `omwSetRenderer` (saves synced, reload; online play resumes like an F5). WebGPU is
  disabled for a new opt-in while the server says "off". Single player has no page settings
  panel: `?renderer=` and the saved choice apply there too.
- **Telemetry** (opted-in boots only): `renderer= rAsk= adapter= rFallback= gpuLost= gpuErr=`;
  `deploy/mp-health.py` adds "WebGPU given up while running" by reason (device-lost, gpu-errors,
  start-failed, start-refused) and the windows with uncaptured errors.

**The stages from here:**

1. **Volunteers:** only after WG6 + WG11 render a playable game and WG15 has a first table. Ship
   an `OMW_WEBGPU=1` engine (the row appears) with `webgpu = "opt-in"`; announce the setting.
2. **Per-browser default flip:** `webgpu = "default"`, `webgpuFor = ["chrome-desktop"]` first,
   then `edge`, then others, each only where mp-health shows fallback and device-loss rates and
   frame time no worse than WebGL2 for a week. Reverting is the same edit back (restart), or the
   `webgpu-off` file at once.
3. **WebGL2 stays** in every shipped build and boots on any failure; removing it is a separate
   decision outside this module.

## WG5-WG12: implementation plans (planned, not implemented)

These need C++ in the renderer and shaders, which cannot be verified without bakes. Each is
written as the order to do it in, the files, and the risks. Shared prerequisite for all of them:
a **WebGPU backend under OSG** (route B in WG1): a recording layer that turns OSG's
`StateSet`/`Drawable` draw traversal into WebGPU pipelines, bind groups and draws, beside the
GL path, selected at runtime (`Module.__omwRenderer`). It lives in a new
`openmw/components/wgpu/` (or an OSG patch), compiled only under `OMW_WEBGPU`.

### WG5 (OT3-247) shaders: GLSL ES 3.00 to WGSL

Inventory: 76 files under `openmw/files/shaders` (compatibility/ 39 incl. objects, terrain,
groundcover, water, sky, shadowcasting, gui, bs/*, ripples_*.frag, luminance/*; core/ 6 incl.
gui and four `.comp`: lighting/cluster, lighting/cull, ripples_blobber, ripples_simulate; lib/ 31
includes) plus 4 `.omwfx` (adjustments, bloomlinear, debug, internal_distortion).

Plan:
1. **Log the permutation set** from WebGL2 runs: in `ShaderManager::getShader` (shadermanager.cpp
   ~:820-946, after `@define` expansion and the GLES `$link` merge) print a hash + the define map
   under a `?shaderlog=1` page flag; walk Seyda Neen, Balmora, an interior, water, rain, PP on.
2. **Offline bake** (decided over a runtime translator: the translators are several MB of wasm):
   a `wasm-build/bake-wgsl.sh` that feeds each logged permutation through glslang (GLSL ES 3.00
   -> SPIR-V) and Tint (SPIR-V -> WGSL), validates, and writes `shaders/wgsl/<hash>.wgsl` into
   fsroot (so openmw.data carries them). Tint over naga: Dawn's own frontend, same validator the
   browser runs.
3. **Binding layout** (WGSL has no loose uniforms): group 0 per-frame (view/proj, fog, sun,
   time, shadow matrices), group 1 per-material (textures, samplers, material colours, alpha
   ref), group 2 per-draw (model matrix, light indices) as a dynamic-offset UBO. A source pass
   before glslang rewrites loose `uniform` declarations into these blocks (StateUpdater and
   ShaderVisitor list which uniform comes from where).
4. **omwfx**: `fx/pass.cpp:281-436` builds the GLES source; run its output through the same bake
   when a technique is compiled for the first time (user techniques: offline only for shipped
   ones; a user `.omwfx` on WebGPU is refused with a message until a runtime path exists).
5. **Runtime**: ShaderManager on WebGPU looks up `<hash>.wgsl`; a miss logs the define map and
   falls back to WebGL2 at the next boot (a sessionStorage flag `omw.wgslMiss`, read by WG13
   beside the device-loss count).

**Run and validated (2026-11-24, OT3-247)** on the laptop, without a browser: every permutation
the web engine builds translates to WGSL that naga validates, with sidecars WG6's parser reads.

- **Tools**: `bash wasm-build/webgpu/fetch-shader-tools.sh` (host only, no docker, ~3 min) puts
  glslang **16.6.0** (the Khronos Linux release binary) and naga-cli **30.0.1** (built with its own
  Cargo.lock by a standalone Rust **1.99.0**) in `wasm-build/webgpu/.tools/bin`, plus the Khronos
  GLES headers the host expander compiles against. Every download (release tarball, crate, the
  three Rust components, six headers) is checked against a sha256 pinned in the script before it
  is unpacked. `.tools/` is gitignored and in `.dockerignore` (it holds the Rust toolchain).
  naga over Tint stays (Tint ships no pinnable binary); Chrome's Tint still has the last word at
  pipeline creation.
- **Permutations without a capture**: `node wasm-build/webgpu/permutations.mjs` writes
  `wgsl/corpus.host.json` (gitignored; not in `wgsl/out`, which the link packs). It compiles the
  engine's OWN `components/shader/shadermanager.cpp` for the host with `__EMSCRIPTEN__`
  (`tools/shader_expand.cpp`: the web `$link` merge, dedupe and GLES rewrite run as in the
  browser), then OSG's builtin conversion (copied from deps/src/osg), over the define maps each
  call site builds (cited in the file) with the settings `play/index.html` writes: 27 object
  materials (diffuse, normal/specular/parallax/RG normals, dark, detail, decal, glow, env+bump,
  gloss, alpha test with and without A2C, blending, additive, particles incl. soft and weather),
  4 groundcover, 11 terrain layers, terrain composite, sky, water with and without refraction,
  shadow casting (8 alpha funcs), gui, debug draw, depthclipped (precipitation occlusion and the
  transparent pass), the fullscreen triangle with the post fallback, luminance and ripple
  fragments, and the 7 omwfx passes of the 4 shipped techniques (re-assembled from fx/pass.cpp's
  own header template and default vertex shader, the engine's flat `omw_*` uniforms and each
  technique's uniforms; structure exact, `#line` numbers may differ from a capture). 117 scene
  permutations + 7 passes = **105 distinct sources, 68 programs**; every template outside
  `NOT_ON_WEB` and every omwfx pass is covered; all scene sources are valid GLSL ES 3.00 by
  glslang (the bloomlinear passes are not: OT3-918). A browser capture can still replace or add to
  it (`--corpus`); the bake takes `wgsl/corpus.json` first when present.
- **Bake**: `node wasm-build/webgpu/wgsl-bake.mjs` (28 s): per source `glslang -E`, then
  `wgsl-prep.mjs` (below), `glslang -V`, naga to WGSL (with `--keep-coordinate-space`: by default naga's SPIR-V reader negates `gl_Position.y` in every vertex module, assuming Vulkan's y-down clip space, which drew every canvas pass upside down and cancelled the render-texture flip; OT3-921), naga again on the WGSL; then each program's
  stage interface is compared (every fragment input is a vertex output at the same location with
  the same type). Writes `wgsl/out/<hash>.<stage>.wgsl` + `.wgsl.reflect` + `manifest.json`, and from them
  `wgsl/pack` (OT3-1865, `wgsl-pack.mjs`): all of it in one file with each different line once, which is what ships.
  Result: **105/105 translate and validate, 68/68 programs match, 105/105 sidecars parse with
  `scene_logic.cpp parseReflection`** within WebGPU's default limits (`test/reflect_check.cpp`),
  and the block offsets equal glslang's std140 offsets for all 1163 members glslang reports.

What WebGL GLSL needs before naga takes it, all done in `wgsl-prep.mjs` (WebGPU-only; the GLSL
the default build compiles is untouched):

| problem | fix |
|---|---|
| loose uniforms (WGSL has none) | one std140 block per stage, in declaration order; types whose std140 and WGSL layouts differ are widened (mat2 -> vec4 read as `mat2(v.xy, v.zw)`; float/int/vec2/vec3 arrays -> vec4 arrays read through `.x/.xy/.xyz`), so the WGSL offsets (`layoutBlock`, = scene_logic's) are the std140 ones |
| combined `sampler2D` (naga's SPIR-V reader: "invalid id") | each becomes texture + sampler, uses become `sampler2D(t, s)` |
| a function taking a sampler (naga cannot type a depth texture / comparison sampler arriving as a parameter) | specialised per call with the global sampler substituted (`omw_shadow2DProj__shadowTexture0`) |
| `textureProj` on `sampler2DShadow` (naga mistypes the projective compare) | `texture(s, c.xyz / c.w)` |
| `out mat3` varyings (WGSL inter-stage values are vectors) | three column varyings copied around the original `main` |
| varying locations (WGSL matches by location, the two stages are baked apart) | one table per program group: the sorted union of its fragments' inputs; a vertex output no fragment reads becomes a private (max 16, checked) |
| ES 3.10 reserved words (`sample`) | renamed `omw_es310_*` |
| depth textures read as `sampler2D` (opaqueDepthTex, refractionDepthMap, orthoDepthMap, omw_SamplerDepth) | `unfilterable` texture + `nonfiltering` sampler |
| omwfx vertex stages write clip space from `_omw_Vertex` with no projection matrix, so the bridge's render-texture y flip (done in the projection uniforms) never reaches them (OT3-252) | `clipFlip`: one more uniform `omw_wgFlipY`, LAST in the vertex block (no offset moves), and `main()` negates `gl_Position.y` when it is non-zero; the bridge sets 1 into a texture, 0 into the canvas |

**Bind group layout** (WG5 bake v1; maxBindGroups 4, 3 used):

| group | binding | what |
|---|---|---|
| 0 | 0 | vertex stage uniform block (all its loose uniforms), dynamic offset |
| 0 | 1 | fragment stage uniform block, dynamic offset |
| 1 | 2i, 2i+1 | fragment stage texture i and its sampler, in declaration order |
| 2 | 2i, 2i+1 | vertex stage texture i and its sampler |

Vertex inputs: `osg_Vertex` 0, `osg_Normal` 1, `osg_Color` 2, `osg_SecondaryColor` 3,
`osg_FogCoord` 4, generic attributes at the index the engine binds (`aOffset` 6, `aRotation` 7,
`_omw_Vertex` 0), `osg_MultiTexCoordN` 8+N (the sidecar names the slot). The planned split into
per-frame / per-material / per-draw groups is NOT done: WG6 refills every block per draw from the
uniform map anyway; splitting (to bind the per-frame group once) is a WG6 optimisation, and the
bake can move uniforms by name once WG6 says which are per-frame. Largest blocks: ~1.7 KB
(objects/groundcover, `LightBuffer` mat4[16]).

**Download cost** (the shipping strategy: baked WGSL in the `OMW_WEBGPU=1` openmw.data, no
translator in the wasm): 105 modules = **1,478,967 B of WGSL, 276,637 B brotli**; sidecars
128,731 B, 41,368 B brotli; **~318 KB brotli in all** (naga's output is verbose: inlined
`let _eN` temporaries). A runtime translator (glslang + naga/Tint as wasm) would be several MB.

Known gaps: `centroid` is dropped by naga's SPIR-V reader on both stages (consistent, so pipelines
are valid; it only matters with MSAA); the omwfx sources are re-assembled, not captured;
permutations a real walk adds (mods' materials, settings other than the page defaults) need a
capture or a new entry in `permutations.mjs`; the miss path covers the rest at runtime.

**To run it before an `OMW_WEBGPU=1` bake** (the link ships whatever `wgsl/pack` holds, and stops when that is not the pack of `wgsl/out`):
`bash wasm-build/webgpu/fetch-shader-tools.sh && node wasm-build/webgpu/permutations.mjs && node wasm-build/webgpu/wgsl-bake.mjs`
in the checkout the image is built from. `permutations.mjs` first asks `keycheck.mjs` whether every shader a player can
meet is in its list, with the settings the page itself writes at every start (OT3-1189), and ends the bake when not,
or when the check itself breaks (`OMW_KEYCHECK=warn` goes on). Until 25 December
the part that runs the page's settings had never read the real page: from its first commit (af813c77c, 24 December) it broke on the
first line it looked for, so it had passed nothing. Its first real run found no start without its shaders. Tests: `server/test/webgpu-wgsl.test.ts` (the host
corpus end to end when the tools are there, ~35 s).

A shader that names a new texture or value, even with its look off, is drawn on the old path by the WebGPU rebuild, or stops the
rebuild's shader build. `node wasm-build/webgpu/rebuildcheck.mjs` says which (`rebuild-knows.json` is the list of what has a place there;
test: `rebuildknows1238.test.ts`).

Then `node wasm-build/webgpu/tintcheck.mjs [bake dir]` (OT3-2640) puts every module, and every program as a
pipeline with the default limits, through Chrome's compiler on its software adapter: the bake asks naga only, and
Tint refuses some of what naga takes. A few minutes, no game and no GPU. With `--firefox` the same through Firefox (naga of
another version, wgpu's rules for a pipeline), as long; it needs Mesa's software Vulkan.
**All 16 values that may go from a vertex to a fragment shader are used** by three object shaders: nobody can add one to
`objects.vert` without taking one away (`docs/webgpu-engine/limits.md`, with the other limits).

Capture: `?shaderlog=1` on the page wraps `shaderSource` and `omwShaderDump()` saves
`omw-shaderlog.json`. `wasm-build/smoke.mjs` saves it without the download, with a WebGPU run's
`globalThis.__omwWgslMisses`, as `/tmp/omw-<label>-shaders.json` (the one-browser capture,
`~/opentes3-work/wg-capture.sh`, puts it next to the PNG).

**The first world boot (2026-11-24, OT3-248): every scene module missed, and why.** The menu drew
(gui, fullscreen) but in `?nomw&start=Village` sky and objects (and two omwfx passes) logged
`[gpu] wgsl miss`. A capture of the same run showed the bridge's hashes equal the browser's
(sha256 of what `shaderSource` got), so the bake had baked other sources:
1. **Wrong shader tree.** The engine loads `fsroot/resources/shaders` and
   `fsroot/resources/vfs/shaders` (tracked copies; link-openmw.sh preloads `fsroot@/`), not
   `openmw/files/shaders`. The copies lack the two "Modified by Virtastic" header lines, which moves
   every `#line` of the expansion. `wgsl-bake.mjs` `SHADER_DIR`/`OMWFX_DIR` now name the fsroot
   copies; a test keeps the two trees equal but for that header.
2. **Reverse-Z is on in the browser.** Chrome's WebGL2 exposes `EXT_clip_control`, so depth.cpp
   logs "Using reverse-z depth buffer": `@reverseZ` is 1 (scene and omwfx header). WG9's premise
   ("the baked modules are the @reverseZ 0 sources") was wrong, see OT3-922.
3. **`distorionRTRatio`** = `0.250000`, a global the PostProcessor adds (postprocessor.cpp:181).
4. **OSG define variants.** objects.frag imports `FORCE_OPAQUE` and `DISTORTION`; OSG compiles one
   source per StateSet define string (the character preview: FORCE_OPAQUE 1, blended parts 0). The
   bridge hashes per (shader, define string) and the host list carries the preview variants
   (`withOsgDefines`, the same insertion as scene_logic `withShaderDefines`).
5. **Materials the list did not predict**: a normal map on UV set 1, a particle system without the
   soft effect. `wgsl/captured-keys.txt` (committed) holds ShaderManager keys captures saw that
   the built-in list lacks; they are expanded on the host like the rest (so vertex and fragment
   still pair into programs). Add a capture with
   `node wasm-build/webgpu/permutations.mjs --add-capture <omw-<label>-shaders.json>`.

Evidence: `wasm-build/webgpu/test/fixtures/capture-hashes-2026-11-24.json`, the 28 ShaderManager
sources of that capture by hash; webgpu-wgsl.test.ts reproduces every one from its key and checks
the host corpus holds it (4 tests fail on the previous tree). Not ShaderManager sources and not
recorded: OSG's own `gl3_VertexShader`/`gl3_FragmentShader` defaults (no draw used them).

### WG6 (OT3-248) core scene

Order: textures -> pipelines -> objects -> terrain -> groundcover -> lights/fog -> actors.
1. **Textures** (`resource/imagemanager.cpp:206, :269`): upload DXT as `bc1/2/3-rgba-unorm(-srgb)`
   when `texture-compression-bc` (required by WG13 for now); BGRA swizzle on upload; mip chains
   from the DDS (no generateMipmap on compressed data). Uncompressed: `writeTexture` + a mip
   compute/blit pass. Later a CPU BC decode for mobile adapters (then BC can become optional).
2. **Pipeline cache** keyed on (shader permutation hash, vertex layout, blend, depth/stencil,
   cull, topology, colour formats). Warm-up during the loading screen; count creations per frame
   and log `[gpu] pipelines created after warm-up: n` (acceptance: 0).
3. **Draw recording**: replace the GL draw in `osg::State`/`Geometry::drawImplementation` for the
   WebGPU path with recorded draws into a per-frame render pass; vertex/index buffers created once
   per `osg::BufferObject` and updated with `writeBuffer`.
4. **Uniform feed**: `sceneutil/stateupdater.cpp:154-181` (fog, lights) and lightmanager.cpp:63
   write into the group-0/2 UBOs instead of `osg::Uniform`.
5. Composite maps (`terrain/compositemaprenderer.cpp:68`) and object paging RTT on WebGPU render
   targets; alpha-to-coverage (`renderingmanager.cpp:195`) maps to the pipeline's
   `alphaToCoverageEnabled`.

Risks: OSG's per-StateSet model means many pipelines; morph/skinned geometry
(`morphgeometry.cpp:67`, npcanimation) updates buffers every frame (ring buffer); the scale of the
OSG fork. This is the bulk of the 27-42 week estimate.

**Implemented (2026-11-16), unbaked and never run.** Three layers, all compiled only with `OMW_WEBGPU=1`:

| file | knows | does |
|---|---|---|
| `webgpu/osg/osg_wgpu_bridge.cpp` | OSG, OpenMW headers (C++20, own compile line in link-openmw.sh) | `omw_webgpu_start()` -> `omw::wg::installSceneBridge()` sets `osgUtil::CullVisitor::prototype()` before the viewer exists; the cull visitor gives every culled drawable a draw callback; that callback records the drawable (in OSG's final bin order, after `osg::State` applied its state) instead of the GL draw. Reads GL state from `State::getLastApplied*`, uniforms from `State::getUniformMap()` plus the four matrix builtins, textures from the applied texture units, cameras from `RenderInfo::getCurrentCamera()`. A `GraphicsContext` swap callback ends the frame. Rig/morph geometry: their `cull()` applies the frame's output geometry (one of two, rewritten and dirtied each frame it animates) with the cull visitor, so that plain `osg::Geometry` is recorded; its arrays' modified counts are in the geometry version, so its cached buffer is rewritten once a frame and shared by every pass that draws it (OT3-248, 2026-11-28: the RigGeometry/MorphGeometry branch that was meant to stream it never ran and is gone). |
| `webgpu/wgpu_scene.{hpp,cpp}` | webgpu.h, not OSG | Caches of WGSL modules, bind group / pipeline layouts, pipelines (`PipelineKey`), bind groups, textures, samplers, interleaved vertex buffers (<= 3 bound per draw: per-vertex, BIND_OVERALL, a (0,0,0,1) constant for missing inputs), index buffers; uniform and streamed-vertex rings (one `writeBuffer` per ring buffer per frame; a full ring chains another buffer mid-frame, OT3-967); one render pass per camera; one submit per frame, with the WG9-WG12 frame hooks run around it (`wg_device.hpp`, the bring-up clear loop stops once the scene presents). |
| `webgpu/scene_logic.{hpp,cpp}` | nothing (C++17) | All decisions: GL modes -> topologies (fans/quads/loops/polygons indexed), vertex formats (widening), GL blend/depth/cull/offset -> pipeline state, pass conventions, pipeline key, texture upload plans (BC native, CPU BC1/2/3 decode without the feature or for non-multiple-of-4 bases, BGRA as `bgra8unorm`, RGB/L/LA/A expanded, CPU box-filter mips), samplers, WGSL uniform layout and packing by reflection, the reflection parser, module naming, sha256, ring allocator. 200+ host checks. |

**Textures (2026-11-23, OT3-248 texture slice)**, decided in `planUpload` (host-tested) and run by
`wgpu_scene.cpp` `textureFor`/`uploadLayer` (em++ syntax-checked, never run):

| source (as osg::Image reports it) | with `texture-compression-bc` | without (or base not a multiple of 4) |
|---|---|---|
| DXT1 RGBA / DXT3 / DXT5, with a DDS chain | `bc1/2/3-rgba-unorm(-srgb)`, every stored level written as is | CPU decode of each stored level to `rgba8unorm` |
| the same without stored mips | native, **one level** (no GPU mip generation on compressed data; the WebGL2 path's OSG patch drops these to LINEAR, which one level matches; counted by `__omwTexStats.compressedNoMips`); log `[gpu] bc without stored mips: one level`. Since OT3-1070 the 31 retail WORLD textures of this kind reach the bridge already decoded to RGB(A)8 by imagemanager (the RGB/RGBA row below: CPU box-filter chain); what still lands here is GUI | CPU decode + CPU box-filter chain |
| DXT1 **RGB** (OSG: every DXT1 DDS without `DDPF_ALPHAPIXELS`, most of Morrowind's) | native when `bc1PunchThroughPixels` finds no texel of any level selecting the 3-colour index 3; otherwise CPU decode (GL reads that index opaque black, `bc1-rgba-unorm` transparent) | CPU decode, index 3 opaque black |
| RGBA / BGRA bytes | `rgba8unorm` / `bgra8unorm` (no CPU swizzle; the web imagemanager already swaps BGRA bytes) | same |
| RGB internal format fed 4 bytes (DDS X8R8G8B8) | CPU copy with alpha forced to 255 (was: alpha from the X byte) | same |
| 16-bit DDS: R5G6B5, A1R5G5B5/X1R5G5B5, A4R4G4B4/X4R4G4B4 (BGRA + `_REV`, or RGBA + `_REV` after imagemanager's relabel, same bytes), GLES 5551/4444 | CPU expansion to `rgba8unorm` (was: skipped, sampled white) | same |
| RGB, BGR, L, LA, A bytes | expanded to `rgba8unorm`; CPU box-filter mips when the sampler wants mips | same |
| any bytes under an internal format **without alpha** (OT3-959: RGB, RGB565, RGB16F, L, R/RG, legacy `3`, ...; the texture's own `setInternalFormat` wins over the image's) | alpha forced to 255 (RGBX/BGRX copy, or `forceOpaqueAlpha8` after LA/A/5551/4444 expansion); alpha-carrying BC blocks (GL_RGB over DXT5) CPU-decoded and forced | same |

**Formats without alpha (OT3-959, 2026-11-28).** GL samples alpha = 1 from a texture whose internal
format has no alpha channel, whatever was uploaded, drawn or cleared into it. WebGPU has no
format for most of these (no rgb8, rgb16f, rgb565), and no texture-view swizzle everywhere, so
the bridge stands them in with an rgba format and keeps the stored alpha at 1. The rule is
`glFormatSamplesOpaqueAlpha(GL internal format) && texFormatHasAlpha(WebGPU format)`
(`forcesOpaqueAlpha`, host-tested; r8/rg8/r16f/rg11b10 sample alpha 1 natively and are left alone).
- **Images**: forced at upload (CPU side): `planUpload` treats every such internal format as the
  RGB case (RGBX/BGRX copies, X1555/X4444) and sets `forceOpaque` for conversions that can carry
  alpha (LA, A, RGBA5551/4444, BC2/BC3/BC1-alpha decodes, which it now decodes instead of going
  native); `uploadLayer` sets alpha 255 before the write. The bridge takes the texture's own
  internal format when it set one (`USE_USER_DEFINED_FORMAT`): `loadingscreen.cpp` and
  `savegamedialog.cpp` put GL_RGB over RGBA screenshot bytes.
- **Render targets and image-less textures** (MyGUI's 1x1 GL_RGB dummy, the precipitation depth
  camera's GL_RGB dummy, an RGB `SceneUtil::RTTNode` colour format): forced at write time, no
  shader change. `textureFor` creates the texture cleared to (0, 0, 0, 1) on every level and
  layer, in a command buffer of its own submitted at once (WebGPU zero-fills, alpha 0; the frame's
  pass may be open); `beginPass` clears such an attachment with alpha 1 whatever `glClearColor`
  says; and the pipeline key carries a per-target bit (`opaqueAlphaTargets`) that drops alpha
  from that target's `writeMask` (`targetWriteMask`). The stored alpha stays 1, so sampling,
  blending against DST_ALPHA and a WG12 readback all see 1, as on GL. Cost: one tiny submit per
  such target's creation, and one pipeline variant per draw state used on it.
- Not covered (none in the engine today): float images (RGB16F/RGB32F internal fed RGBA float
  data keep their alpha; RGB float data is still unsupported), a compute pass writing an RGB
  storage target (ripples are RGBA16F), a 3D render target. The post targets are RGBA8/RGBA16F on
  the web (`postprocessor.cpp`), so they are unaffected. WebGL2 is untouched: all of it is in
  `wasm-build/webgpu/`, compiled only by an `OMW_WEBGPU=1` bake.

Samplers: `samplerFor(osg::Texture min/mag filter, wrap S/T/R, max anisotropy)`; CLAMP and
CLAMP_TO_BORDER become clamp-to-edge; non-mip min filters set `lodMaxClamp` 0; anisotropy only
when all three filters are linear (WebGPU rule), clamped to 1..16.

**The page keeps refusing WebGPU without `texture-compression-bc`** (WG13 `OMW_GPU_FEATURES`
required list, `kFeatures` in omw_webgpu.cpp). The CPU decode is host-tested against known
blocks but has never run on an adapter without the feature, and it costs 4x (BC3) to 8x (BC1)
GPU memory for every texture. Live it sends 4.5% of sessions to WebGL2, nearly all Mali phones
(OT3-2037). To lift the refusal: run the decode path in a browser with the feature masked
(`?renderer=webgpu&wgnobc=1`; the log says `[gpu] features: ... missing=texture-compression-bc`
and `[gpu] BC decoded on the CPU`), measure GPU memory on the Seyda Neen walk, then
move `texture-compression-bc` to the optional list in both places (renderer-select.test.ts keeps
them equal). Until then the decode only serves non-multiple-of-4 BC images and RGB DXT1 images
that use the punch-through index.

Pipeline cache counter: `PipelineStats` counts per frame (`beginFrame`/`endFrame`); after warm-up the
line reads `[gpu] pipelines created after warm-up: n (total t; in f frames, last frame F: k, worst w)`,
at most once a second (acceptance: never printed).

**Depth follows GL per draw (OT3-922, 2026-11-24).** The engine runs reverse-Z in the browser
(Chrome's WebGL2 has EXT_clip_control: "Using reverse-z depth buffer"): ClipControl ZERO_TO_ONE on
the scene root, reversed projections already in WebGPU's [0, w], AutoDepth's mirrored compares,
depth cleared to 0. The bridge leaves a projection alone when the draw's ClipControl is ZERO_TO_ONE
(`remapGlProjectionForClip`), takes AutoDepth's applied function (`appliedDepthFunction`) and the
camera's clear value; shadow casting (ClipControl NEGATIVE_ONE_TO_ONE, plain osg::Depth) and the
GUI keep the standard remap. Before this every main-scene fragment landed in [0.5, 1] and was
tested LEQUAL against a 0 clear, so nothing in the world could pass. The line below is the
original record (its "standard Z" premise assumed @reverseZ 0 sources).

**Conventions** (agreed with WG9-WG12, `wg_conventions.hpp`): every pass is standard Z (the canvas
gets depth32float, clear 1, GL compares unchanged; WG9 2026-11-24 did NOT adopt reversed-Z, see WG9);
render-texture passes **flip clip y** (rows stay in GL order, winding swaps), as the helpers assume.
The bridge remaps `osg_ProjectionMatrix` and `osg_ModelViewProjectionMatrix` per pass
(`remapGlProjection` from `wg_shadows.hpp`, then the y flip for textures). OpenMW's own
`projectionMatrix` uniforms (local map, character preview, precipitation occlusion) are NOT
remapped: check each where it reaches `gl_Position`.

**WG5 <-> WG6 module contract.** Lookup, under `/resources/shaders/wgsl` (the link preloads
`wasm-build/webgpu/wgsl/pack` there and `wgsl/templates` at `.../templates`, opt-in bake only; since OT3-1865 a name is
looked up in `modules.pack`, `wg_shaderpack.hpp`, and only then as a file):
`<sha256-16>.<vert|frag|comp>[.clip].wgsl` where the hash is over the source as WebGL compiles it
(the bridge reproduces it: `osg::Shader::getShaderSource()` plus OSG's
`convertVertexShaderSourceToOsgBuiltIns`, on EVERY stage as OSG's Shader.cpp runs it, whose stage
check is commented out, then OSG's StateSet define insertion for a shader that imports defines
(`withShaderDefines`, below); the host corpus is hashed the same way; verified 2026-11-24 against a
capture, OT3-248), then `templates/<template>[.clip].wgsl` for templates WebGL
never sees. Each module has a **`<module>.wgsl.reflect` sidecar** (`omw-wgsl-reflect 1`; lines
`stage`, `entry`, `workgroup x y z`, `block g b size`, `uniform g b offset type arrayCount name`,
`texture g b unit 2d|2darray|cube|3d float|unfilterable|depth|uint|sint name`,
`sampler g b unit filtering|nonfiltering|comparison name`, `storage g b unit format write|read|readwrite name`,
`input location position|normal|color|secondarycolor|fogcoord|texcoordN|attribN name`,
`clipdistances`); wgsl-bake.mjs writes it (2026-11-24, layout in WG5 above). A texture's or
sampler's `unit` is only the bake's declaration index: OpenMW sets each map's unit per material
through the GLSL sampler uniform, so wgpu_scene reads the int uniform of that name and falls back
to `unit` (`textureUnitFor`). `nonfiltering` (with an `unfilterable` texture) is a depth texture
read through a GLSL `sampler2D`: a NonFiltering layout entry and a nearest sampler
(`nonFilteringSampler`). Every uniform block is bound with a dynamic
offset. A miss logs `[gpu] wgsl miss: <template> <hash>` once and appends
`{template, hash, source}` to `globalThis.__omwWgslMisses` (corpus input); the draw is skipped.

**Probes**: `_omw_wgpu_last_draws()`, `_omw_wgpu_mark_warm()`, `_omw_wgpu_pipelines_after_warmup()`;
log lines `[gpu] scene bridge installed`, `[gpu] scene presents the surface`, `[gpu] frame N:
draws= skipped= passes= missingModules= missingUniforms= missingTextures=` (first frame and frames
with skips, at most 1/s), `[gpu] warm: N pipelines before warm-up` (after `mark_warm` or 600
frames without a new pipeline), `[gpu] pipelines created after warm-up: n (total t; in f frames, last
frame F: k, worst w)` (acceptance: never).

**Remaining for WG6** (in order): bake `wgsl/out` into the `OMW_WEBGPU=1` image (WG5 "To run it"); compile fixes from the first
`OMW_WEBGPU=1` bake (nothing here has met emdawnwebgpu's header or OSG under em++); terrain
composite maps (recorded since 2026-11-24, below: verify in a capture); (the post canvas is recorded since WG10, MyGUI since WG11, below); a cleared pass for RTT cameras that
record nothing in a frame; `osg::Observer` covers deletion, but an address reused within one frame
is not; then the acceptance walk (Seyda Neen, Balmora night, one interior, side by side with
WebGL2; MP movement scenario with `HARNESS_RENDERER=webgpu`): s992-webgpu-walk, below (OT3-966).

**Audit 2026-11-28 (OT3-248) against the 17eabffd s988 WebGPU capture** (both clients'
`client-*.log` and `shaders-*.json`): WGSL misses 0 (every captured permutation key, the WebGL2
runs' too, is in permutations.mjs or captured-keys.txt), missingModules 0, no "not recorded" class.
The one WebGPU error was the depth-stencil view (fixed, above). The rest of the log is GL parity:
"uniform not found ... (never set on this program: 0, the GL default)" and "texture missing:
sampler '<declared, unsampled>' (sampler uniform unset: declaration index)" (reflectionMap,
lastShader, opaqueDepthTex from lib/core/fragment.glsl, the sky's maskMap outside the moon pass), the
moon's 0x0 `Texture2D` ("render target format 0x0000"), and one frame that outgrew the uniform
ring (OT3-967, fixed below). By area: objects, terrain (+ composite maps), particles (WG7), UV/TexMat animation
(OT3-924) and fog (`osg_Fog_*` from StateUpdater, `skyBlending`'s sky texture in the post-target
pass, GL row order) ride the generic recording; per-object light lists (LightManager's cached
light-list StateSet: `LightBuffer[@maxLights]`, `PointLightCount`) are uniforms the GL program
last received; skinned/morphed actors are their per-frame output geometry (above); Tex_OpaqueDepth
was unwritten on WebGL2 too (transparentpass.cpp, `__EMSCRIPTEN__`), so soft particles matched
(OT3-962 now writes it on WebGL2: see the post chain's depth input below; OT3-984 writes it on
WebGPU: "The opaque depth" under WG10).
Groundcover was broken (instancing, fixed above); retail has none. Not proven yet: night, an
interior and the MP movement scenario on WebGPU (OT3-966).

**Render-to-texture clears, missing-value counters (OT3-982, 2026-11-28, unbaked).** s992 on 833e1eaf
(Arc) drew the distant land pitch black with white rims, the water without the sky in it, and the
minimap black, on WebGPU only. (1) The far land: `fog.glsl` blends the last tenth of the view distance
into the sky RTT (`sky blending = true` on the web: `mix(sampleSkyColor(gl_FragCoord.xy / screenRes),
colour, fade)`), so near the far plane a fragment is whatever the sky RTT holds, and the white rim is
the fog colour where the fade is still partial. The sky RTT (sky.cpp `SkyRTT`) and the water
reflection/refraction (water.cpp) are `SceneUtil::RTTNode`s, which set the camera's clear mask but
never its colour; OSG's `CullVisitor::apply(osg::Camera&)` then clears their stage with the PREVIOUS
stage's colour (`CullSettings::CLEAR_COLOR` still set in the inheritance mask; `setClearColor` /
`setClearMask` drop the bits), i.e. the scene camera's fog colour, which shows wherever the sky dome
is transparent (towards the horizon). The bridge read the camera's own, never-set (0,0,0,1), so those
targets cleared black. Now `targetFor` resolves the stage's clear over RenderInfo's camera stack
(`stageClearOf` -> scene_logic `resolveStageClear`, host-tested). (2) The minimap is the local-map
RTT, which sets its colour (black) and mask itself, so (1) does not explain it: every RTT camera now
logs once `[gpu] rtt pass '<camera name>' WxH ...: N draws` (and again for its first pass with draws),
which says on the next capture whether `LocalMap` records draws (then look at the GUI sampling / the
fog-of-war overlay) or none (then at the cull/frame of its three frames). (3) A texture replaced while
a frame is open (a composite map sampled before its first compile, a resized target, an osg::Texture
deleted mid-draw) was destroyed at once under that frame's commands (the submit fails validation, the
frame is lost); its destroy now waits for the submit (`texGraveyard`). (4) `missingUniforms` /
`missingTextures` counted every reflected name a draw had no value for: thousands a frame, nearly all
GL parity. Each is now classified by the GL program the draw ran with (`DrawInputs::glBinding`: no
location = the GL compiler dropped it, **unused**; a location nothing was applied to = GL draws its
default too, **glDefault**; else a real **missing**) and the counters line reads
`missingUniforms= missingTextures=` (real misses only) `glDefaultUniforms= unusedUniforms=
glDefaultTextures= unusedTextures=`, followed by `[gpu] frame N by name: uniforms missing ...; glDefault
alphaRef 812, ...; unused ... | textures ...` (top 8 per kind; on the draw path a miss is classified and logged once, per module uniform or per
(sampler id, unit, source) on top of OT3-983's first-miss path, and then only counted by name id,
`MissCounts`; the names are looked up when the line prints); both print once a second while a real
miss lasts. The expected unused set: `reflectionMap`, `lastShader`, `opaqueDepthTex` (declared by
`lib/core/fragment.glsl` in every scene shader, sampled only by water/post/soft particles); `clusterFar`/`gridSize` (clustered lighting, never
set under the legacy lighting the web runs) and `alphaRef` where no alpha test is set are expected as glDefault
or unused, whichever the GL compiler made of them.

**The minimap and the far land, root causes (OT3-982, 2026-11-30, unbaked).** The 79e64d78 s992
client logs (rc-wg644 `harness-out/client-walk-*.log`) settle both. (5) The minimap: every WebGPU
local map render lost its frames. The local map camera culls `Mask_SimpleWater`, so it draws the
simple water (water.cpp `geom2`), a child of the shader water's "Water Root", whose stateset puts the
refraction DEPTH texture on unit 3. The simple water's objects shader declares `reflectionMap` and
`lastShader` (`lib/core/fragment.glsl`) and never reads them; `lastShader` has no sampler uniform,
and the old unit choice for an unset sampler was its declaration index (3), so the draw bound the
depth target under a Float binding: "None of the supported sample types (UnfilterableFloat|Depth) of
[Texture "omw-rtt"]", an invalid bind group, and the whole command buffer of the frame refused at
the submit. The errors come in batches of 2 to 5 (the local map camera's frames) right after each map
request and never before the first `rtt pass 'LocalMap'`. OT3-984 (41917c01) binds the default when
a texture cannot be bound as declared; the source is now fixed too: `bindResources` picks the unit as
GL reads it (scene_logic `samplerChoice`, the GL program asked once per program and texture through
`GlBindingCache`): a sampler the GL compiler dropped gets the declared type's default (no unit, no
texture lookup: also ~3.7k lookups a frame fewer on the Balmora exteriors), an unset one that GL reads
takes unit 0 (GLSL ES: a sampler uniform starts at 0), a set one its value. (6) The cells around
the start had a black minimap for the whole session: their maps are requested at the end of the first
cell load, before the WebGPU device is up ("Local map: RTT camera created" 19:39.6, "[gpu] device
ready" after 19:42), so the camera's frames went to the hidden GL context, and `requestMap` does not
render a segment twice for the same neighbours. Under `OMW_WEBGPU`, `CameraLocalUpdateCallback`
holds the camera's frame count while `MWRender::WebGpu::holdOneShotRtt()` (the device is starting,
`omw::wg::deviceStarting`) says so, at most 1200 update traversals. (7) The far land, what (1) did not
fix: `stageClearOf` read RenderInfo's camera stack, but SceneView draws the pre-render stages
(`drawPreRenderStages`) BEFORE the view's stage pushes its camera, so for the sky RTT and the water
RTTs the stack held only the RTT camera itself and they still cleared (0,0,0,1) ("rtt pass
'SkyCamera' ... clear colour rgba(0.00,0.00,0.00,1.00)" in daylight); the far land in the sky blend
drew exactly (0,0,0) (balmora-port: the hills behind the town, distant towers and trees). The
`RecordingCullVisitor` now records, in `apply(osg::Camera&)`, the clear of the stage a camera is
culled in (OSG's `previous_stage`, already resolved), and `stageClearOf` resolves the camera's
inherited bits against it (scene_logic `clearAtCull`) before falling back to the stack. Also: the
`rtt pass` line counted only draws off the OT3-983 fast path, so it said 0 draws for every camera.
Proof on an `OMW_WEBGPU=1` bake: s992 (no `[gpu] error type=` line, no `texture not bindable as
declared` line for the simple water, the minimap drawn on every exterior view, the hills of
balmora-port lit; `rtt pass 'SkyCamera'` with the fog colour) and s989.

**A camera with nothing to draw** (OT3-2145). GL clears a stage with or without draws; a pass here opens with the
first recorded draw, so an empty one kept its old picture: `GlobalMap::clear()` (a camera with only a clear)
wiped nothing, and indoors the sky blend faded far walls into the last outdoor sky. `ClearUndrawnStage` (the bridge)
opens the pass after such a stage has drawn nothing (`clearsUndrawnStage`).

**Water at the shore: GL-incomplete depth textures (OT3-1012, 2026-11-30, unbaked).** s989's Seyda
Neen grazing view on b7c67860: WebGPU drew a dotted bright fringe on the waterline, greyer shallow
water (band mean RGB 58.0/61.9/64.4 against WebGL2's 53.1/61.7/68.8) and a shadow seam through it;
open water matched. Cause: the water's refraction depth (`refractionDepthMap`, water.cpp unit 3) is
RTTNode's `GL_DEPTH24_STENCIL8` attachment with LINEAR filters and no compare mode
(sceneutil/rtt.cpp). GLES 3.0 section 3.8.13 makes such a depth texture INCOMPLETE, so WebGL2 reads
(0,0,0,1) at every texel, the far plane under the web's reverse-Z: water.frag's realWaterDepth is
huge everywhere, the shallow water takes the full depth tint, the shore never fades into the
refraction (wobbly shores) and the bump offset is never suppressed. WebGPU bound the real depth
through a nearest sampler (DEPTH_AS_FLOAT), so it drew the shore WebGL2 never shows, including the
texels the refraction clip plane removed right at the waterline (the web clip plane has no
`clipFudge`, unlike ClipCullNode's), which hold the RTT clear colour: the bright dots. WebGPU now
binds what WebGL2 reads: `glReadsIncompleteDepth` (scene_logic, host-tested) picks a non-comparison
binding of a depth texture with no compare mode whose filter is not NEAREST (mag) / NEAREST or
NEAREST_MIPMAP_NEAREST (min), and `bindResources` binds `glIncompleteTexture` ((0,0,0,1) RGBA8)
there, logging `[gpu] depth texture '<name>' under sampler '<sampler>' is incomplete on WebGL2 ...`
once. The same holds for precipitation occlusion's `orthoDepthMap` (LINEAR DEPTH_COMPONENT24). The
post depth targets are NEAREST since OT3-962 and keep the real depth. Making the web RTT depth
NEAREST (both renderers would then draw the shore, and the web refraction clip plane would need the
clip fudge to lose the fringe) changes the WebGL2 picture and is a separate decision. Proof on an
`OMW_WEBGPU=1` bake (no WGSL change): s989 seyda-neen grazing and coast with no fringe and the
shallow band within a few levels of WebGL2's, the s1001 shore/dock pairs, and the log line naming
the refraction depth under `refractionDepthMap`.

**Water at the shore, both renderers (OT3-1014, 2026-11-30, unbaked).** The maintainer delegated look
calls on 2026-11-30 and wants the web to match desktop OpenMW, so the web now draws the shore. RTTNode's
depth attachments (`sceneutil/rtt.cpp`) and precipitation occlusion's `orthoDepthMap` sample NEAREST
under `__EMSCRIPTEN__` (after desktop's LINEAR), so WebGL2 reads the real refraction depth: the shore
fades into the refraction, the shallows take less tint and the bump offset is suppressed at the
shore, as on desktop. `glReadsIncompleteDepth` no longer matches them (scene_logic_test OT3-1014), so
WebGPU binds the real depth too with no bridge change, and the OT3-1012 log line for
`refractionDepthMap` no longer appears. The fringe that WebGPU drew before OT3-1012 is gone at its
cause: the refraction's shader clip plane (`water.cpp`, `webShaderClipPlane`, written by
`ClipCullNode`'s `FlipCallback` every cull) now carries desktop's `clipFudge` (2.5 u plus a share of
the eye's height above the water) and flip, so the refraction keeps the geometry just above the
waterline instead of the RTT clear colour. The reflection's plane is the clip node's too since
OT3-1016 (it kept the underwater side of the mirrored view before; seen only at reflection detail >= 1). Rain occlusion only
matters with `[Shaders] weather particle occlusion` on (off by default on the web). Proof on a bake
(both engines; no WGSL change): s989 seyda-neen grazing/coast and s1001 shore/dock pairs, a soft
shore without a dotted fringe on WebGL2 and WebGPU alike, and no `[gpu] depth texture
'...' under sampler 'refractionDepthMap' is incomplete` line.

**Ring overflow (OT3-967, fixed 2026-11-28, unbaked):** the 17eabffd s988 capture logged
`[gpu] frame 28: draws=421 skipped=836` then `[gpu] uniform ring grown to 4194304 bytes`: the
1 MiB uniform ring refused every block past its end on the first world frame (the ring grew only
for the next frame), so that frame was presented with two thirds of the world missing, and so
would each later first-time peak. `RingAllocator` (scene_logic, host-tested) is now a chain of
buffers: an allocation that does not fit the current one moves to the next, and past the last
one it chains a new buffer mid-frame (at least as big as the whole ring so far, a power of two;
`[gpu] <uniform|vertex> ring full: chained buffer N`), created right after that alloc with its
own bind groups (the bind-group key names the buffer of each block, every dynamic offset stays
256-aligned within its buffer). The next frame start replaces a chain by one buffer (a power of
two >= 1.5x the frame's demand, `[gpu] ... ring grown to N bytes (one buffer)`, bind groups of
the old uniform buffers dropped), so a steady demand creates nothing per frame (WG6); either log
says "after warm-up" when it happens past warm-up. Caps: one uniform buffer 16 MiB, the uniform
chain 64 MiB; vertex 64/128 MiB. Only an allocation past the cap is refused (logged once,
`ring at its cap`, the draw counted in `skipped=`); a demand above one buffer's cap keeps its
chain. The uniform ring now starts at 4 MiB, what a retail exterior needed. Acceptance: no
`skipped=` above 0 in a retail boot's counters line.

**CPU cost of the recording (OT3-983, 2026-11-28, unbaked).** On the 833e1eaf bake the WebGPU
exteriors cost 3-7x WebGL2 on the same Arc A750 (s992: seyda-street p50 79.7 vs 28.7 ms,
balmora-port 194.0 vs 25.8 at 2785 draws, interior 11.0 vs 6.5) and the engine's own frame time
tracked the frame, so the time was CPU in the recording (~60 us per draw), not the GPU. What a
draw did, read from the code path (an objects draw: 23 vertex-block + 30 fragment-block uniforms,
5 textures, 5 samplers):

| cost per draw (before) | why it was expensive | now |
|---|---|---|
| ~66 uniform asks by name (every reflected uniform, each sampler unit twice, a missing texture's re-ask) | each: a `std::string`, `osg::Uniform::getNameID` (a global mutex and a `std::map<std::string>` of every uniform name), the program's location and last-applied maps, on a miss two more string-keyed maps; native x86 shape: 132 ns per ask vs 12 ns by id | `DrawInputs::uniformId`: names interned when a module loads (`wg_perf.hpp` `NameTable`), the bridge resolves each id once (`IdSlots<UniformName>`: osg name id, builtin enum) and asks the location by osg name id; a sampler named as its texture reuses its unit |
| a log key + line per never-set uniform (17720 a frame at balmora-port) and per unbound declared texture (9451) | four `std::string`s and a `std::set<std::string>` probe before logOnce said "seen" | formatted only for a new (module, uniform) / (sampler, unit, source) (`SeenKeys`); the counts are unchanged |
| the block filter over both modules' uniforms, `std::map` mirror lookup, `std::set<std::string>` everSet | per block per draw | `BlockPlan` per program block; everSet by name id |
| a fresh ring slice per block | every byte uploaded each frame | a block whose bytes it already put in this frame's ring binds that slice (`BlockMemo`, keyed by a frame serial) |
| `buildGeometry` (a dozen vectors) on every draw of cached geometry; the pipeline key encoded 1 + 2 x bucket times per primitive; three module/program map lookups | allocations and copies | the layout kept with its buffer; one encode per lookup compared as bytes; a one-entry program memo |
| setPipeline per draw, setVertexBuffer x2-4 (the constant attribute every draw), setIndexBuffer, setBindGroup per group | a wasm -> JS crossing and a Dawn call each | `EncoderStateCache` skips what the pass already has bound; reset per pass encoder and on every release |
| five `dynamic_cast`s + two type-name searches in `Recorder::record`; a type-name search per draw in `RecorderCallback` | | exact `osg::Geometry` / `Terrain::TerrainDrawable` go straight to the recording; the readback check once |
| per frame: any texture release (cell unload) dropped every bind group | all recreated next frame | only the bind groups naming the released views, purged before the next lookup |

The breakdown is measured, every 5 s: `[gpu] perf frame N (F frames, W s): per frame draws= prims=
drawMs= frameMs= (max) submitMs= pipelines= bindGroups= writeBuffer=n/KiB writeTexture=n/KiB
uniformBlocks= reused= uniformKiB= lookups= encoder= skipped= geometryUploads=` (drawMs: CPU inside
`Scene::draw`; frameMs: the bridge's recorded frame, beginFrame..endFrame, OSG's draw traversal
included; submitMs: ring uploads + finish + submit), and `globalThis.__omwWgpuPerf` with the same
averages, which s989 logs per WebGPU spot (`wgpu perf ...`). Left on the per-draw path, not changed
here: `shaderInfo`'s define string for shaders importing defines (objects.frag: built per draw, as
OSG's own GL apply does), `glStateOf`'s nine `dynamic_cast`s, the `ShaderSource` string copies.
**Verify at the next `OMW_WEBGPU=1` bake:** s992/s989 with `HARNESS_GPU=intel`: the perf line's
`lookups=` close to the asks of the draws (not 66 per draw through strings), `skipped=` a large
share of `encoder=`, `bindGroups=` 0 at a standing view, and the exterior p50 against WebGL2
(acceptance: within 1.5x, OT3-983); the picture unchanged against 833e1eaf (ssim per pair).

**What the 79e64d78 bake measured, and the next cuts (OT3-983, 2026-11-30, unbaked).** s992 on
79e64d78 (Arc, 1 lane): exteriors 1.6-2.2x WebGL2 (balmora-street p50 63.9 vs 29.4 ms). Its perf
line there: 1432 draws, drawMs 25.5 (17.8 us a draw inside `Scene::draw`), frameMs 47.5 (so ~15 us a
draw in OSG's draw traversal and the bridge around it), lookups 76198 (53 a draw), unusedUniforms
6129 and unusedTextures 3736 a frame. Cut next, the picture unchanged: (a) a uniform the GL compiler
dropped is not asked for at all (`skipUniformAsk`, the GL verdict once per program and module in
`GlBindingCache`; the asks of a dropped name were the expensive kind: two `std::string`-keyed map
searches in the bridge); wgsl-prep's own `omw_wg*` uniforms are always asked; (b) OT3-982's sampler
choice gives an unread sampler the default without a uniform ask, a texture lookup or `textureFor`;
(c) `programSources` finds a draw's shader records by its `PerContextProgram` (checked against the
program's shaders and the PCP's define string, dropped with a shader), so the define string of
objects.frag is no longer built per draw; (d) `ShaderSource` holds `std::string_view`s into those
records (no per-draw copies, the template name past the small-string buffer); (e) one `DrawSource`
for the run of `recordGeometry` (its vectors keep their capacity); (f) the observer's watch set is
hashed (`watch` runs per draw for the geometry and each primitive set). Still on the path:
`glStateOf`'s `dynamic_cast`s, `StateInputs`' per-draw matrices, OSG's own state apply into the
hidden GL context. Verify: the perf line's `lookups=` and `drawMs=`/`frameMs=` per draw against the
numbers above, and the s992 exterior p50 against WebGL2.

**What b7c67860 measured, and the cuts after it (OT3-983, 2026-11-30, unbaked).** s992 on b7c67860
(a34be416 baked): balmora-street 1540 draws, drawMs 21.4 (13.9 us a draw inside `Scene::draw`),
frameMs 43.0 (27.9 us a draw in all): ~14 us a draw went to OSG's draw traversal around the recording
and the bridge's own per-draw work; exteriors 1.4-2.1x WebGL2 (s992 frame p50 seyda-street 49.6 vs
28.1 ms, region-watch 39.8 vs 19.1; s989 Balmora 49.9 vs 25.8). Read from the code path, that
traversal still applied every leaf's state INTO THE HIDDEN WebGL2 CONTEXT: `RenderLeaf::render` ->
`State::apply` and `applyModelViewAndProjectionUniformsIfRequired` -> `PerContextProgram::apply` ->
`glUniform*` (the model-view, normal and model-view-projection matrices of every draw, the leaf's
material uniforms), `Drawable::draw` -> `glBindVertexArray` (and emscripten's FULL_ES glue calls
`getParameter(ELEMENT_ARRAY_BUFFER_BINDING)` after each bind), program switches, `glEnable`/`glDisable`
and the blend/depth/cull/mask attributes. F48's count (engine.cpp) was ~6 WebGL calls a draw, 43% of
them uniforms; each is a wasm -> JS call, a WebGL validation and a command for the GPU process, and
under OT3-920's quiet context nothing reads any of them (no draw, clear or blit reaches it; the bridge
reads OSG's bookkeeping, not GL). Cut, the picture unchanged:
- (a) **OSG's state calls stop in wasm while quiet.** The context's `osg::GLExtensions` entry points
  for uniforms, `glUseProgram`, `glBindVertexArray` and blend separate/equation/colour point at no-ops
  (`wg_glquiet.hpp` `QuietExtensions`, swapped by the bridge's `syncGlQuiet` at each frame start and
  each swap, restored on a loss); the direct core calls OSG makes by name (`glEnable`, `glDisable`,
  `glDepthFunc`, `glDepthMask`, `glDepthRangef`, `glCullFace`, `glFrontFace`, `glColorMask`,
  `glPolygonOffset`, `glBlendFunc`, `glStencil*`, `glLineWidth`) are native definitions in
  `wg_glquiet.cpp` that forward to `emscripten_glX` unless quiet (the `wg_readpixels.cpp` mechanism).
  OSG keeps all of its bookkeeping, so what the bridge reads is unchanged. Kept: every object
  creation, size, binding (texture binds: a later `texImage` must hit the right texture) and query.
  Counted: `glSkipped=` per frame on the perf line (and `__omwWgpuPerf.glSkipped`), the total in the
  `[gpu] hidden GL:` line's `state calls N`.
- (b) **Casts by dynamic type.** `glStateOf`'s nine `dynamic_cast`s per draw, the clip control, each
  unit's texture and the attribute divisor go through `wg_perf.hpp` `TypeCastCache` (the cast of an
  `osg::StateAttribute` only depends on the object's dynamic type: one real cast per type, then a
  `typeid` read; exact for any object at any address); the cull visitor's two
  `dynamic_cast<RecorderCallback*>` per culled drawable are a `typeid` test (`RecorderCallback` is final).
- (c) **The draw matrices on first ask.** `StateInputs` copies the model-view and the GL projection
  and computes nothing more until a shader asks: the remapped projection (the same for a camera's
  draws), OpenMW's remapped `projectionMatrix` and the normal matrix (the same under one transform)
  come from one-entry memos keyed by the bits of their input (`ValueMemo`), MVP per draw when asked.
- (d) **Only the vertex slots the pipeline reads.** The per-draw slot (BIND_OVERALL arrays) was bound
  on every draw, whose geometry has its own buffer, so the encoder cache never skipped it; an unread
  slot is a hole in the pipeline (scene_logic `vertexBuffersRead`).
Not changed, next: the texture binds (`glBindTexture`/`glActiveTexture` would need a lazy bind that
flushes before every texture-consuming call), one index and one vertex buffer per geometry (an arena
would let `setIndexBuffer`/`setVertexBuffer` skip across draws), the uniform asks' two `std::map`
searches in OSG's `PerContextProgram`, and the uniform blocks (already one ring upload per frame:
`writeBuffer=` ~13 a frame; a block is reused only when it equals its program's previous one).
**Verify at the next `OMW_WEBGPU=1` bake** (s992 with `HARNESS_RENDERER=both HARNESS_GPU=intel`, and
s989), against b7c67860's balmora-street line: `glSkipped=` about 3-5 a draw (5000-7000 a frame at
~1540 draws; 0 means the swap never happened: look for `[gpu] hidden GL quiet: OSG state calls`);
`encoder=` down by up to one issued call a draw; drawMs about 12-13 us a draw (was 13.9); frameMs
about 20-23 us a draw (was 27.9), i.e. frameMs - drawMs about 8-10 us a draw (was 14); the exterior
p50 against WebGL2 (acceptance 1.5x); the picture unchanged (ssim per pair against b7c67860).

**After 5e0d6f72: OSG's map searches, texture binds, the key allocation (OT3-983, 2026-11-30, second
round, unbaked).** The maintainer's bar (2026-11-30): WebGPU must match or beat WebGL2 before any
default flip. Read from the code path after 5e0d6f72, what a draw still paid that WebGL2 does not:
- **Two `std::map` searches per uniform ask.** ~36 asks a draw (1d7e11cf: lookups 30805 for 843
  draws) each ran `PerContextProgram::getUniformLocation` (a `std::map<nameID>`) and then the
  last-applied list (a `std::map<location>`): ~70 tree walks of cache misses a draw. Now a slot per
  (`PerContextProgram`, scene name id) (`wg_perf.hpp` `OwnerSlots`) holds the location, found once,
  and the last-applied entry's node (`FindMemo`: a `std::map` node never moves, and the list only
  grows between links). All slots start over at any program link: `wg_glquiet.hpp` `LinkCounter`
  wraps the context's `GLExtensions::glLinkProgram`/`glProgramBinary`, the only calls before which
  `linkProgram` clears both maps (a new `PerContextProgram` at a freed address is linked before it is
  applied), and a GL-path draw moves the epoch too (`Debug::DebugCustomDraw`'s
  `resetAppliedUniforms`). An ask by name, or before the counter is installed, searches as before.
- **~20 `osg::State` reads a draw, each an out-of-line call and a `std::map` find** (glStateOf's 8
  attributes and 5 modes, the clip control, each sampler's unit, each generic array's divisor). Now
  each keeps its stack node (`StateReads`, `FindMemo` on `State`'s maps, which only `releaseGLObjects`
  clears), reset at every frame start; the same answers (last applied value/attribute, false/null
  without a stack).
- **Texture binds still reached WebGL.** OSG binds every changed unit of every draw
  (`glActiveTexture` + `glBindTexture`, 2-6 calls a draw) and nothing reads the bindings while quiet,
  except a later upload. Now they are recorded while quiet (`wg_glquiet.hpp` `LazyTextureBinds`: the
  last per unit and target wins) and issued, all of them, right before any call that reads a texture
  binding or the active unit: every texture upload/storage/copy/mipmap call, `texParameter*`,
  `getTexParameter`, `getParameter`, `deleteTexture`, and a `bindTexture`/`activeTexture` from JS (the
  context wrappers call `omw_wg_glq_flush_binds` first). `glBindTexture`/`glActiveTexture` are native
  overrides (direct callers); `osg::State`'s own `_glActiveTexture` (resolved to
  `emscripten_glActiveTexture`) is pointed at the deferring one by the bridge at the frame quiet starts,
  and the model starts from GL's active unit then. Going loud flushes first. GL's bindings are what
  the eager calls would have left at every point something reads them (host test against a fake
  context). The `[gpu] hidden GL:` line says `texture binds deferred D, issued I`.
- **The pipeline key** was encoded into a fresh vector per primitive (an allocation and a free) and
  hashed byte by byte: now `PipelineKey::encodeInto` kept capacity, and the previous primitive's
  bytes are compared first (`LastBytesMemo`; pipelines are never released).
- **The attribute list** (each reflected input matched against the layout's slots, then sorted) is
  kept per cached geometry and vertex module (two entries, dropped on every upload).
- `textureSource`'s composite-map set is hashed.
Counted on the perf line: `osgFinds=` (OSG map searches left in the frame: ~90 a draw before;
expected a few hundred a frame at a standing view, more only in a frame that links programs),
`plans=` (draws whose attribute list was kept), `keyMemo=` (pipelines found by the last key), and
`__omwWgpuPerf.osgFinds/plans/keyMemo`.

**Render bundles: not yet (OT3-983, 2026-11-30).** GPURenderBundle would replace a run of draws'
encoder calls by one `executeBundles`. In this model it does not pay and is not safe to add blind:
(a) a bundle bakes each `setBindGroup`'s dynamic offsets, while every draw's uniform blocks land at
a new ring offset each frame (the ring rewinds per frame) and the model-view of every draw changes
whenever the camera moves, so a bundle would be stale the next frame unless the uniforms move to
persistent per-draw slots (camera matrices in a per-pass group, the rest in a slot per draw: a
change to wgsl-prep's layout and the WG5 bake); (b) it saves only the issued encoder calls, about
4.7 JS crossings a draw (1d7e11cf: encoder=3099 issued for 843 draws, plus the draw), not the input
gathering, because "this draw is unchanged" can only be known by reading its inputs; (c) OSG culls and
re-sorts (the transparent bin by depth) every frame, and occlusion queries and depth-range viewport
changes cannot be in a bundle, so runs would be short outside static opaque terrain. Next step,
measured first: a Chrome performance trace of one exterior frame at the next bake, the time in wasm
against the time in the WebGPU JS calls. If the calls dominate after this round, the follow-up is
persistent per-draw uniform slots plus bundles per static opaque run (OT3-1017).

**Round 3: one JS call per pass for the encoder (OT3-1017, 2026-11-30, unbaked).** The bar is
WebGL2 parity. After `EncoderStateCache`, a draw still made ~4.9 render pass calls (1d7e11cf
balmora: `encoder=` 5682 issued and 4089 skipped for 1466 draws, plus one draw call each), and each
was its own wasm -> JS crossing through emdawnwebgpu's wrapper: under MEMORY64 every pointer and
uint64 argument reaches JS as a BigInt and is converted, `WebGPU.getJsObject` finds the pass and the
object, then the `GPURenderPassEncoder` method runs (Blink, the Dawn wire). The four options:
- **(c) batching the calls: done.** Every call on the scene pass goes through `Impl::pass*`, which
  records it in `wg_perf.hpp` `PassCommands` (32-bit words in wasm memory: the format is in the
  header) or, off, makes it as before. `flushPass` replays the list into the pass with one EM_JS,
  `omw_wg_pass_replay_js`, which makes exactly the calls emdawnwebgpu's wrappers would (same
  `getJsObject`, the same int-to-string `IndexFormat` table, `WGPU_WHOLE_SIZE` as undefined, dynamic
  offsets as a range of the heap's `Uint32Array`, the two-argument `setBindGroup` without them),
  in the same order. It replays before the pass ends, before any bind group or buffer a recorded call
  may name is released (`releaseBuffer`, `dropBindGroups`, `purgeReleasedViews`, the ring
  consolidation: a released handle leaves emdawnwebgpu's table and its address can come back as
  another object), and whenever the list passes `kFlushWords` (64 Ki words, ~2600 draws). The
  `GPURenderPassEncoder` sees the same calls, so the picture is the same. **Setting:** on by default;
  `?wgbatch=0` (harness: `HARNESS_WGBATCH=0`) or `globalThis.__omwWgpuBatch = false` before the first
  frame give the direct path; a replay that fails (no emdawnwebgpu table, no pass, a call that threw,
  a malformed list) turns it off for good with `[gpu] pass command batching off: ...`. **Measured on
  the host** (node 26's V8, a wasm64 + pthreads + memory-growth build of the real emdawnwebgpu
  v20260423 wrappers against a fake pass, 1d7e11cf's call mix of 4.75 calls a draw): the wrappers
  alone cost 1.05-1.12 us a draw; recording and one replay per frame cost 0.35-0.38 us a draw: **~0.7
  us a draw saved, ~1 ms a frame at 1500 draws**. The Blink and Dawn-wire cost of each
  `GPURenderPassEncoder` call is the same on both paths and is not measured here (the Chrome trace
  OT3-1017 asks for). Counted: `replays=` and `batched=` on the perf line, `__omwWgpuPerf.replays/
  batched/batching`, s989's `pass replays N (M calls)`; the log says `[gpu] pass command batching: on`.
- **(a) persistent per-draw uniform slots: not done, no gain alone.** The uniform upload is already
  one `writeBuffer` per ring buffer a frame (1d7e11cf: ~28 a frame, 2.4 MiB, `submitMs` 1.1 ms for the
  uploads, the finish and the submit together), and the bytes are packed and compared per draw
  either way. Slots would save part of 1 ms a frame at a standing view and nothing while the camera
  moves: every draw's vertex block holds `osg_ModelViewMatrix`/`osg_ModelViewProjectionMatrix` (the
  camera's view times the draw's model, computed by OSG on the CPU in double), so a camera move
  rewrites every block. Their only payoff is (b).
- **(b) render bundles for static opaque runs: not done, not sound yet.** A bundle bakes the dynamic
  offsets and the block contents it points at, and those change with every camera move (above). A
  bundle would need the view out of the per-draw block (a per-pass group, the shader computing view
  x model on the GPU): a wgsl-prep layout change and a WG5 rebake, and a float product on the GPU
  whose last bits differ from OSG's double one (not an identical picture, and depth fighting at
  distance to check). Even then only opaque static runs qualify (OSG re-sorts the transparent bin
  every frame; occlusion queries and depth-range viewports cannot be in a bundle). Worth it only if
  the trace shows the remaining Blink calls dominate.
- **(d) skipping more set* calls: nothing redundant left to skip.** `EncoderStateCache` already
  skips 42% (4089 of 9771 set* on 1d7e11cf); what it issues changes for real per draw: group 0's
  dynamic offsets (each draw's blocks are a new ring slice), the geometry's own vertex buffer, the
  primitive set's own index buffer, and group 1 and the pipeline at material changes. Removing calls
  (not only their crossings) needs a different layout: static geometry in shared vertex and index
  arenas drawn with `firstIndex`/`baseVertex` (setVertexBuffer and setIndexBuffer once per arena, ~2
  calls a draw fewer, Blink side included; freed ranges quarantined until the frame's submit, since
  `writeBuffer` lands before the commands that recorded the old bytes), and group 0 bound once per
  pass with the draw's blocks picked by `firstInstance` from a storage buffer (a wgsl-prep change,
  instancing kept apart). Both are follow-ups, measured first.

Expected at the next `OMW_WEBGPU=1` bake (the same s992/s989 runs as below; an A/B on that one bake
with `HARNESS_WGBATCH=0`): `[gpu] pass command batching: on` and no `batching off` line; `replays=`
about the passes of a frame (10-12) plus rare full-list flushes; `batched=` = `encoder=` + `prims=`
(the issued set* calls and the draws, ~4.9 a draw on 1d7e11cf's mix); drawMs ~0.7 us a draw below the
`HARNESS_WGBATCH=0` run (balmora-street, ~1540 draws: ~1 ms a frame); frameMs the same ~1 ms lower;
the picture identical between the two runs (ssim 1.0 per pair, same `[gpu]` error count). At round
2's expectation (drawMs 8-9 us a draw), batching makes it ~7.5-8.5, and the exterior p50 ~1.15-1.35x
WebGL2: (c) alone does not reach parity. The trace splits what is left between wasm (the bridge's
input gathering) and the Blink calls; the arenas and the per-pass group 0 are next if the calls lead.

**Verify at the next `OMW_WEBGPU=1` bake** (s992 with `HARNESS_RENDERER=both HARNESS_GPU=intel`, s989),
against b7c67860's balmora-street line (1540 draws, drawMs 21.4 = 13.9 us a draw, frameMs 43.0 =
27.9 us a draw) and 5e0d6f72's expectation (drawMs 12-13, frameMs 20-23 us a draw): the log has
`[gpu] uniform asks: per-program slots on` and `[gpu] hidden GL quiet: texture binds deferred`;
`osgFinds=` in the hundreds a frame, not ~10^5; `keyMemo=` a large share of `prims=`, `plans=` close to
`draws=`; `glSkipped=` up by the deferred binds (2-6 a draw); the hidden GL line's `issued` far below
`deferred`; drawMs about 8-9 us a draw; frameMs about 13-16 us a draw (balmora-street ~20-25 ms at
1540 draws); the exterior frame p50 about 1.2-1.4x WebGL2 (acceptance 1.5x; the maintainer's bar is
1.0x); the picture unchanged (ssim per pair against the previous bake; no `[gpu] error`, no FRAME_BUFFER
fallback line from OSG's RenderStage).

**Geometry arenas and the recorded frame's split (OT3-1020, 2026-11-30, unbaked).** The bar is
WebGL2 parity. What 88b3e8a1 measured (s992, rounds 1-3 baked; client perf lines in the s992 evidence
of that bake): balmora-street frame p50 44.7 ms on WebGPU against 29.9 on WebGL2 (region-watch 29.5
against 19.8), about 1.5x. The perf line at that view (frame 19758, 1477 draws): drawMs 12.97 (8.8 us
a draw inside `Scene::draw`), frameMs 28.53 (19.3 us a draw from the first recorded draw to the
submit), submitMs 1.16, encoder= 4458 issued and 3974 skipped (3.0 set* calls a draw), batched= 5940
(the issued calls plus one draw each), replays= 10, lookups= 59499 (40 a draw), uniformKiB 2421,
geometryUploads 62 a frame (skinned NPCs rewritten every frame), osgFinds 18. So the frame outside
frameMs (update, cull, the event loop: the same work on both renderers) is about 16 ms, and the whole
gap to WebGL2 (about 15 ms) is inside the recorded frame. What WebGL2 spends on its draw traversal
there is about 30 - 16 = 14 ms, GL calls included.

What the GPURenderPassEncoder calls themselves cost, measured in Chromium 157 headless on the laptop
(the renderer thread's Blink bindings and Dawn wire serialization; the adapter does not matter for
that side, the run used SwiftShader), 40 passes of 1500 draws, 3 rounds (`wasm-build/webgpu/tools/
wg-call-cost.html`, the command in its header):

| calls a draw | us a draw |
|---|---|
| setBindGroup(0, 2 dynamic offsets) + setVertexBuffer + setIndexBuffer + drawIndexed (the 88b3e8a1 mix) | 0.84-0.89 |
| setBindGroup + drawIndexed (arenas) | 0.27-0.31 |
| drawIndexed alone (arenas and group 0 once per pass) | 0.09-0.10 |
| setVertexBuffer + setIndexBuffer alone | 0.28-0.45 |
| setBindGroup alone | 0.23-0.25 |

So the calls cost about 1.3 ms of the 28.5 ms recorded frame at balmora-street (plus the replay's own
JS, about 0.35 us a draw by round 3's host measurement). They are not what leads: about 13 ms is
`Scene::draw` (8.8 us a draw) and about 11 ms is OSG's draw traversal and the bridge's input
gathering outside it (frameMs - drawMs - submitMs - the replay). Done here:

- **(1) Geometry arenas: done** (`wg_arena.hpp`, `wgpu_scene.cpp` `GpuArena`/`arenaAlloc`/
  `retireArenas`/`freeVertexStorage`/`freeIndexStorage`). Static geometry is sub-allocated in one
  vertex arena, index lists in one arena per format (uint16, uint32); a pass binds each once and a
  draw names its data with drawIndexed's `firstIndex`/`baseVertex` (draw's `firstVertex`). Rules: a
  geometry's vertices start at a multiple of its stride (baseVertex = offset / stride), its per-draw
  element (BIND_OVERALL arrays, stride 0) right after them with an offset of its own; index ranges
  4-aligned and padded (writeBuffer); rewritten in place when the new version fits its range (same
  stride, same index format), else the range is freed and a new one taken; **a freed range is held
  until the frame's submit** (queue.writeBuffer lands before the frame's commands run, so a range
  reused within the frame would overwrite what an earlier draw of it reads); growth doubles the
  buffer (16 MiB vertex, 4 MiB uint16, 1 MiB uint32 to start, each at most 256 MiB, WebGPU's default
  maxBufferSize) and copies the old contents on the GPU with a copy submitted at once (after every
  writeBuffer queued so far; later writes go to the new buffer; draws recorded before still name the
  old buffer, released after the frame's submit), so every range keeps its offset. Kept out: streamed
  geometry (the vertex ring, as before), instanced geometry (groundcover's per-instance slot, which
  firstInstance would also shift), a geometry over a quarter of the cap, and anything an arena at
  its cap cannot hold (logged once): those keep a buffer of their own. A device loss reloads the tab
  onto WebGL2 (WG13), so nothing is rebuilt. **Setting:** on by default; `?wgarena=0` (harness:
  `HARNESS_WGARENA=0`) or `globalThis.__omwWgpuArena = false` before the first frame give a buffer per
  geometry and primitive set as before; the log says `[gpu] geometry arenas: on`. Host tests:
  `test/wg_arena_test.cpp` (alignment, quarantine, coalescing, growth, 400 frames of random traffic
  against the invariants, and a 1477-draw pass through `EncoderStateCache`/`PassCommands`: 3 set* a
  draw with a buffer each, 1 set* a draw plus 2 for the pass with the arenas).
- **(2) Group 0 once per pass: not done.** setBindGroup(0) stays per draw because its dynamic offsets
  change per draw (each draw's blocks are new ring slices); a per-pass group for the camera uniforms
  plus one per-draw offset still makes that call. Removing it needs the blocks read from a storage
  buffer by `instance_index` (firstInstance), which means: every vertex and fragment module rewritten
  by wgsl-prep (a flat varying to hand the index to the fragment stage: the largest program already
  uses 14 of 16 inter-stage slots, 15 with the clip variant), each program's block stride as the ring
  alignment, groundcover kept apart (its per-instance vertex fetch starts at firstInstance), and a
  WG5 rebake. It saves about 0.2 us a draw on the renderer thread (the table: 0.27-0.31 against
  0.09-0.10), about 0.3 ms a frame at 1477 draws, while the uniform asks and packing it would not
  touch are several us a draw. Moving "frame and camera" uniforms to a per-pass block is not sound
  either: GL keeps a uniform per program and a nested StateSet can override `near`, `far`,
  `screenRes` or a shadow matrix for one draw, which only an ask per draw can see.
- **(3) The recorded frame split: done.** The perf line ends `arena= gatherMs= bindMs= replayMs=`
  (and `__omwWgpuPerf.arena/arenaDraws/arenaMiB/gatherMs/bindMs/replayMs`, s989's `arena ..., gather
  ... ms, bind ... ms, replay ... ms`): draws whose geometry came from the arena; the bridge's input
  gathering of a geometry draw (from `recordGeometry`'s start, stamped in `DrawSource::gatherStartMs`,
  to `Scene::draw`); `bindResources` inside drawMs (uniform asks and packing, textures, bind groups);
  the replays' GPURenderPassEncoder calls (Blink and the Dawn wire, what OT3-1017's Chrome trace was
  to split out). frameMs - drawMs - gatherMs - replayMs - submitMs is OSG's draw traversal and the
  pass changes. The timers cost two `performance.now()` a draw more (bind) and one in the bridge,
  about 0.15 us a draw.

Expected at the next `OMW_WEBGPU=1` bake (s992 with `HARNESS_RENDERER=both HARNESS_GPU=intel`; an A/B
on that one bake with `HARNESS_WGARENA=0`), balmora-street against 88b3e8a1's line: `[gpu] geometry
arenas: on`; `arena=` close to `draws=` less the streamed and instanced ones; encoder= down by up to 2
issued calls a draw (vertex and index buffer: 4458 to roughly 1500-2500 at 1477 draws, the rest
group 0 and the material changes); batched= down by the same; replayMs about 0.5-0.8 ms below the
`HARNESS_WGARENA=0` run (0.85 against 0.30 us a draw of calls, plus fewer words to replay); frameMs
about 0.6-1.0 ms lower (some of it given back by the new timers); the frame p50 about 43.5-44.5 ms
against WebGL2's 29.9: **the arenas do not close the gap, and nothing that only removes encoder calls
can** (even the drawIndexed-only path would save about 1.1 ms). The perf line's new split says where
the rest is; read from the code path, expect drawMs (about 13 ms, of which bindMs the larger part:
40 uniform asks, two blocks of about 1.4 KiB copied, packed, compared and copied again per draw) and
gatherMs plus OSG's traversal (about 11 ms) to be the targets of the next round, not the calls. The
picture must be identical (ssim per pair against the `HARNESS_WGARENA=0` run of the same bake; no
`[gpu] error`, no `arena at its cap` line in the walk).

**The per-draw wasm CPU: uniform plans, sampled timers, memos (OT3-1023, 2026-11-30, unbaked).** The
maintainer's bar (2026-11-30): WebGPU matches or beats WebGL2. After OT3-1020 the whole gap at
balmora-street (88b3e8a1: 44.7 against 29.9 ms, 1477 draws) is inside the recorded frame (28.5 ms):
about 13 ms in `Scene::draw` (8.8 us a draw) and about 11 ms in OSG's traversal plus the bridge's
gathering; the encoder calls are about 1.3 ms. To match, the recorded frame has to fall to about
13-14 ms.

**Measured, not guessed: `wasm-build/webgpu/tools/scene-bench/`.** It compiles the real
`wgpu_scene.cpp` (and the files it calls) as the OMW_WEBGPU=1 bake does (em++ -O2, wasm64, pthreads,
simd128, emdawnwebgpu's webgpu.h) against stubbed wgpu* calls, and drives it in node 26's V8 with a
Balmora-like frame: 1477 state-sorted draws over five programs whose `.reflect` files are the real WG5
bake's (three objects pairs, one with a specular map, terrain: vertex block 1568 bytes and fragment
block 1344 with a LightBuffer mat4[16] each), 150 materials, 40 light lists, 700 geometries, the
camera moving every frame, and a `DrawInputs` modelled on the bridge's `StateInputs` (OSG's
last-applied list as a std::map, the per-(program, id) slots, FindMemo, the builtin matrices, ~37
asks a draw after the dropped names). Its base figure, 6.1-7.2 us a draw on the loaded laptop, is
about 75% of what the browser measured (8.8): the model is credible, the browser is slower. What it
showed, read with `node --cpu-prof` (`LINKX=--profiling-funcs`, `CXXX=-fno-inline` to split inlined
code): bindResources was the bulk, and in it the uniform blocks.

Done, the picture unchanged:
- **(1) The uniform plan** (`wg_uniforms.hpp`, `BlockPlan::Member`). Each block member is planned
  once per program: its name id, its `MemberLayout` (offset, the bytes packUniform writes, whether its
  bytes are the source values as they are: float/vec2/vec3/vec4/mat4 from floats, int/uint/ivecN
  from ints, not scalar or vec3 arrays, every element given), the GL verdict (asked until the program
  says, `BlockPlan::Member::gl`; it replaces `uniformGl`) and whether it is wgsl-prep's own `omw_wg*`.
  A draw writes each asked member straight into the program's mirror (`plan.last`): a tight member
  is compared with the source 8 bytes a step and copied only when it differs; any other (mat3's
  padded columns, bool, an int uniform given floats, fewer values than elements) is packed by
  packUniform* into a copy of its extent and copied back only when a byte differs. Before, every
  block of every draw was copied into a scratch block, packed scalar by scalar (a layout switch and an
  integer check per scalar, 256 for the LightBuffer), compared whole with emscripten's memcmp (4 bytes
  a step) and swapped in. The bytes after a draw are exactly the old path's (same function, same
  order), and "no byte changed" is exactly its full-block comparison, so the previous slice is reused
  in the same cases (`wg_uniforms_test.cpp`: 40000 random members of every type, array size, offset
  and value count, and a 6000-draw objects vertex block, against the old path: same bytes, same
  verdict). One difference only at the ring's cap (a refused allocation skips the draw): the mirror
  has the draw's values, as GL's program does after OSG applied them, and the block's slice memo is
  dropped. The objects vertex block alone: 725 to 395 ns a draw in V8 (`wg_uniforms_test --bench`
  under em++), 503 to 290 native.
- **(2) One draw in eight is timed** (`wg_perf.hpp` `DrawTimeSampler`). `emscripten_get_now()` is a
  wasm -> JS call to performance.now(): 0.11 us in V8 (measured), and OT3-1020's split made five a
  draw (the bridge's gather stamp, drawMs' start and end, bindMs' start and end), ~0.55 us a draw.
  Now Scene::draw times one call in `kEvery` (8) and the bridge stamps `gatherStartMs` only when
  `Scene::drawTimedNext()` says the next draw is timed; endFrame scales drawMs, gatherMs and bindMs by
  calls / timed calls before averaging. frameMs and submitMs stay exact. The perf line ends `timed=`
  (timed draws a frame) and `bgMemo=`; `__omwWgpuPerf.timed/bgMemo`.
- **(3) The program group's last bind group** (`Program::GroupMemo`): when a group's key equals the
  previous one (group 0's ring buffers; a run of one material), its bind group without hashing the key
  or searching the map. Stale once any bind group is released (`bindGroupEpoch`, moved by the two
  release sites, `dropBindGroups` and `purgeReleasedViews`).
- **(4) Smaller finds on the draw path**: `defaultTexture` from a flat (dim, sample) table (~4 dropped
  samplers an objects draw each did a std::map search; defaults are never released), `samplerFor`'s
  last eight keys before the hash map (samplers are never released), `PipelineKey::encodeInto`
  through a cursor into a stack buffer (an insert or push_back per field before, ~60 a primitive; the
  same bytes: `scene_logic_test` against the old encoder on 3000 random keys).
- **(5) In the bridge** (syntax-checked, not measurable without OSG): `ForgetObserver::watch` (per draw
  for the geometry and each primitive set) answers from a recent slot (cleared with the object) before
  the hash set; `textureSource` (each sampled unit of each draw) finds its record and composite flag
  in a direct-mapped memo (emptied on any erase from `gTextures` and any change of
  `gCompositeTextures`) instead of two hash searches; the normal matrix memo keys the 13 model-view
  elements the inverse reads (setTrans(0, 0, 0) zeroes the translation first), so meshes of one
  orientation share it wherever they stand (terrain chunks, unrotated statics).

Measured in `tools/scene-bench` (5 runs each, alternating, laptop under a 2-lane sweep): base
(80ec59a4) 6.1-7.2 us a draw, this change 3.7-4.3 us: about -43%, -3.1 us a draw (median). In the
browser's terms (its 8.8 us a draw against the bench's ~6.5): drawMs about 4.9 us a draw, ~7.2 ms
at 1477 draws instead of 13.0; with the bridge's share (the gather stamp and ~0.1-0.3 us of finds)
**frameMs about 22-23 ms instead of 28.5, the frame p50 about 38-39 ms against WebGL2's 29.9: about
1.3x, not parity.**

Why not parity, and what would be next. WebGL2's whole draw traversal is about 14 ms (9.5 us a
draw), GL calls included. On WebGPU OSG still does all of its own CPU work per leaf (StateGraph moves,
`State::apply` with `applyUniformList`'s merge walk and a `PerContextProgram::apply` per uniform, the
model-view, MVP and normal matrix uniforms, `Drawable::draw`'s VAO bind), because the bridge reads
OSG's bookkeeping, and the OSG library is shared with the WebGL2 build (not changed here). So parity
needs the bridge plus the scene (~6.5 us a draw now) to cost no more than WebGL2's GL calls (~2-4 us a
draw). What could get there, each its own change:
- per-draw uniforms apart from the rest: every objects draw writes a ~1.5 KiB vertex block to the
  ring because the model-view and normal matrix are in it (uniformKiB ~2400 a frame); a small
  per-draw block plus material/light/frame blocks bound by offset would leave most draws only the
  matrices to write (a wgsl-prep layout change and a WG5 rebake);
- asks skipped for unchanged sources: the quiet layer's glUniform* no-ops see every location OSG
  re-applies, so a per-(program, location) generation would tell the bridge which slots changed since
  the last draw of that program (no ask, no compare for the others);
- one batched ask per block instead of a virtual call per uniform (~37 a draw);
- the gathering cached per drawable (fillGeometry's streams, primitive sets and version) with OSG's
  modified counts as the check.

Expected at the next `OMW_WEBGPU=1` bake (s992 with `HARNESS_RENDERER=both HARNESS_GPU=intel`, s989),
balmora-street against 88b3e8a1's line (or the OT3-1020 bake's, if baked first): the perf line ends
`timed=` about draws / 8 and `bgMemo=` most of the group binds (the bench: 2839 of 2954, two groups a
draw);
`reused=` and `uniformKiB=` unchanged against the same view (the same reuse verdict); drawMs about 4.5-5.5
us a draw (was 8.8), bindMs about half its OT3-1020 value; frameMs about 22-23 ms; the frame p50
about 1.25-1.35x WebGL2. The picture identical (ssim per pair against the previous bake; no `[gpu]
error`; the `[gpu] frame ... unusedUniforms=` counts unchanged).

**The rest of the gap: value tokens, batched asks, answers kept (OT3-1025, 2026-11-30, unbaked).**
The maintainer's bar (2026-11-30): WebGPU matches or beats WebGL2. OT3-1023's expectation for the
next bake is a balmora-street p50 of about 38-39 ms against WebGL2's 29.9: the bridge plus the scene
cost about 6.5 us a draw, parity needs about 2-4. Every option of the ticket was measured on
`tools/scene-bench` first. The bench now proves the picture too: its stubs fold every buffer write (the
uniform ring, geometry, indices) into one checksum printed at exit, so two builds that must write the
same uniform bytes print the same number, and it can run the same frame against the scene before and
after this change (`OMW_WGPU_UNIFORM_TOKENS`). Its OT3-1023 frame gives every draw its own light list
and orientation, so no uniform block is ever bound again (`reused=0`); the real balmora-street frame
binds about 38% of its blocks again (88b3e8a1: reused 830 of 2199, nearly all fragment blocks: the
same light list and normal matrix as the previous draw of the program). `BENCH_LIGHT_RUN=8
BENCH_ORIENTATIONS=1` gives runs of 8 draws one light list and one orientation: 79% of the fragment
blocks bound again, about the game's. Both frames are reported below.

What the bench showed after OT3-1023 (ablations of the 01b9445b scene, OT3-1023's frame, us a draw):
the asks about 0.9 (the bridge's ~37 a draw), the members' compares and copies about 0.5, the texture
and sampler group about 1.0, the ring copy of the two blocks about 0.3, the rest of Scene::draw about 1.

Done, the picture unchanged (the same checksum on both frames, the same unused/missing counts):
- **(b) value tokens** (`wgpu_scene.hpp` `UniformValue::token`, `wg_perf.hpp` `SourceToken`,
  `newValueToken`, `wg_uniforms.hpp` `sameToken`/`writeAnswer`). An answer may carry a token: nonzero,
  it promises the values of every other answer with that token, and tokens are never reused. The bridge
  gives one per (program, uniform) slot: a new token whenever the osg::Uniform at the location or its
  modified count differs, the uniform held by an `osg::ref_ptr` while remembered (OSG frees a light
  list's uniforms every few frames and makes new ones of the same size and modified count: a raw
  address could come back as another uniform and keep a stale token); the normal matrix and the two
  remapped projections carry their memo's computation token; the model-view, the MVP, a leaf's uniform
  and a subclass's own value carry none. A member whose last write came with the answer's token keeps
  its bytes: no compare, no copy (writing the same values again is idempotent, so "no byte changed" is
  what the full comparison said). Host test: 300 random blocks x 60 draws of answers from pools of value
  sets with tokens, some without, some re-tokened: the same bytes and the same block verdict as writing
  every answer (`wg_uniforms_test` `testTokens`).
- **(c) one batched ask per block** (`DrawInputs::uniformsId`, `UniformAsk`): the block's asks are listed
  once its members' GL verdicts are known (`listBlock`, rebuilt while one is unknown, as the per-member
  asks were), and the bridge answers them in one call with the program's slots found once
  (`OwnerSlots::of`/`in`) and `special()` asked only by the two subclasses that have values of their own
  (`mSpecial`). A double-array uniform gets a buffer per ask (all are answered before any is read).
- **(b) the answers kept while nothing was applied** (`UniformBatchMemo`, `wg_glquiet.hpp`
  `gUniformApplies`). OSG changes a value it holds as applied to a program only in
  PerContextProgram::apply, and only together with a glUniform* call, which while quiet is one of the
  stubs: those now count every call whose values are not one of the State's builtin matrices (the
  model-view, MVP, normal and projection arrays the bridge registers every frame:
  `registerBuiltinUniforms`; OSG re-applies them for every draw, the bridge computes them itself), and
  going quiet or loud moves the count. When a block was last answered for the same program, the count
  and the link epoch have not moved, and the context is quiet, every answer that came from the
  program's applied values is still right as the scene's array holds it: only the builtins, OpenMW's
  projectionMatrix (remapped per pass) and the unanswered are asked again. A batch that had a leaf's
  answer, a subclass's own value or a loud context keeps nothing. The one difference from asking: a
  uniform changed with set() after OSG applied it and before OSG applies it again keeps the applied
  value, which is what WebGL2's program holds (the ask read the new one).
- **Bind group entries only for a new bind group** (`groupEntries`): the key (layout, ring buffers,
  views, samplers, storage views, in that order) is all a draw needs to find its group; the 56-byte
  entries (~14 an objects draw) are built from it only when the group is created.
- **An empty unit's sampler once per program group** (`Program::unboundSampler`): with nothing on its
  unit (~4 samplers an objects draw, the ones whose texture the GL compiler dropped) a binding's
  sampler depends on its declaration only (samplers are never released).

Measured in `tools/scene-bench` (7 runs each, alternating, laptop under a 2-lane sweep, us a draw,
min / median): OT3-1023's frame, 01b9445b 4.01 / 4.47, this change 3.57 / 4.13 (~-10%); the frame
with the game's reuse, 01b9445b 3.57 / 3.98, this change 2.28 / 2.65 (~-35%; 24 of ~35 answers a draw
kept). The same checksums (930a6ebf13d74fac and 228ea0186d2b8bd8 over 100 frames) and counters.

Measured and not done:
- **(a) a per-draw block** (the model-view and normal matrix apart from the material, light and frame
  blocks). Estimated with reflections split by hand (a 112-byte vertex and a 48-byte fragment draw block
  at bindings 2 and 3, the big blocks unchanged otherwise): no wasm CPU gain on either frame (2.71 against
  2.78 us with the game's reuse, 3.67 against 3.92 without), because the blocks' members are already
  skipped by their tokens and two more 256-byte slices and dynamic offsets come per draw; it halves the
  uniform bytes with the game's reuse (1.07 against 2.15 KiB a draw: the big vertex block is bound again
  as often as the fragment one), and adds them without it (3.48 against 3.35). What it would save is the
  browser's writeBuffer of ~1.3 MiB a frame (`uniformKiB=` about 2400 to about 1100), not wasm CPU, for
  a wgsl-prep layout change in every module and a WG5 rebake: its own ticket once a bake shows the upload
  matters (submitMs=).
- **(d) the gathering cached per drawable**: not measurable without OSG in the bench; OSG has no
  geometry-level modified count (setVertexArray dirties nothing countable), DrawArrays::setCount does not
  dirty, so a cache would still read each array's pointer and count: little to save over today's reads.

Expected at the next `OMW_WEBGPU=1` bake (s992 balmora-street with `HARNESS_RENDERER=both
HARNESS_GPU=intel`, against OT3-1023's expectation): the perf line ends `same=` (members unchanged, about
20-30 a draw) and `kept=` (answers kept, most of `same=`), and s989's summary says `uniforms unchanged ...
(... not asked)`; `lookups=`, `reused=`, `uniformKiB=` and the unused/missing counts unchanged; drawMs
about 3.3-4 us a draw (OT3-1023 expected 4.5-5.5); frameMs about 20-21.5 ms; **the frame p50 about
36-37.5 ms against WebGL2's 29.9: about 1.2x, not parity.** What is left: the texture group (~0.5-1 us a
draw in the bench), the ring copy and upload ((a)), the bridge's gathering (fillGeometry, glStateOf,
each unit's texture record) and OSG's own traversal, which WebGL2 pays too.

**Round 6: OSG's traversal and the bridge, measured with the real OSG (OT3-1029, 2026-12-01, unbaked).**
The maintainer's bar: WebGPU matches or beats WebGL2. OT3-1025 left the expectation at ~1.2x (balmora-street
p50 36-37.5 against 29.9), with the bridge's gathering and OSG's own draw traversal (about 11 ms a frame at
88b3e8a1, with the gathering) never measured: scene-bench models the bridge and has no OSG.

**Measured, not guessed: `wasm-build/webgpu/tools/osg-bench/`.** `build.sh <repo> <out>` compiles, as the
OMW_WEBGPU=1 bake does, the real bridge (`osg/osg_wgpu_bridge.cpp` with the OpenMW headers, c++20; its
OpenMW-only paths are never reached, `openmw_typeinfo.cpp` gives their casts a type_info), the real quiet
layer (`wg_glquiet.cpp`), the scene, and links the bake's OSG (deps/wasm64 libosgUtil/libosg/libOpenThreads),
with scene-bench's stubbed webgpu.h (every buffer write in a checksum, 8 bytes a step here). `pre.js`
fakes the hidden WebGL2 context: it links each program with the uniforms its GLSL declares, so OSG finds
real locations. `osg_bench.cpp` draws a Balmora-like graph with `osgUtil::SceneView` every frame (the
camera moving): 1477 objects over 700 shared geometries, 150 material StateSets over five programs, 40
light-list StateSets pushed per object, the root's ~30 uniforms; the GLSL is generated from the real WG5
reflections (scene-bench's), each reflection written under its source's hash, so the bridge finds the
modules as in the browser. It prints the scene's own perf lines and the split per draw (frame = Scene::draw
+ gather + OSG traversal + replay + submit, the browser's formula). `BENCH_LIGHT_RUN=8 BENCH_ORIENTATIONS=1`
make neighbours alike as the game's. node --cpu-prof (`LINKX=--profiling-funcs`, `CXXX=-fno-inline`) on
e0621fc6, the game-like frame, ~10.2 us a draw (node; the browser ran scene-bench ~1.35x slower):
Scene::draw ~5.6 (bindResources ~4.5: the asks ~1.8, the texture and sampler group, the members),
OSG's traversal ~2.9 (State::apply 24% of the frame, State::applyUniformList 18%,
PerContextProgram::apply 15%: two or three std::map searches for each of ~45 uniforms a leaf, and OSG's
reference mutex in each ref_ptr assignment), the gathering ~0.9 (fillGeometry, glStateOf, the watch memo's
misses), the submit ~0.7. kept= was 3.6 answers a draw of ~37: nearly every leaf applies its material or
light list to some program, which moved the global glUniform count OT3-1025 keeps on.

Done, the picture unchanged (the same writeBuffer checksum on both frames, base and head):
- **The bridge's own leaf** (`WgRenderLeaf`; `RecordingCullVisitor::reset` fills CullVisitor's reusable
  leaf list with it, so every leaf a cull hands out is one; a plain leaf OSG makes past the list's end is
  swapped at the next reset). While the scene records into a quiet context with counted links
  (`fastLeafNow`) its render is RenderLeaf::render without the builtin matrix uniforms (State's
  applyModelViewMatrix/applyProjectionMatrix set osg_ModelViewMatrix, the MVP and the normal matrix, an
  inverse, for every leaf, and applyModelViewAndProjectionUniformsIfRequired applied all four: the bridge
  answers them from the State's matrices, the quiet stubs dropped their calls; they are refreshed before
  OSG's own leaf runs again, `BuiltinStaleness`) and with State::apply(const StateSet*) copied from OSG
  3.6.5 (`FastState::applyFast`) but for its uniforms: each PerContextProgram::apply finds the location and
  the last-applied entry through a slot per (program, name id), filled once per program link
  (`wg_leaf.hpp applyThrough`, gLinkCounter's epoch), the same comparison, glUniform* call and stored
  (uniform, modified count); the merge picks OSG's uniform for every name by name id
  (`MergeById`: no string comparisons, ~5% of the frame; only the order of the applies differs, and each
  name has its own location). `?wgleaf=0` / `__omwWgpuLeaf = false`: OSG's leaves; the log says
  `[gpu] draw traversal: WebGPU leaves`, the perf line ends `leaves=` (leaves drawn this way a frame).
- **Kept answers by location** (`wg_leaf.hpp LocationGenerations`, `refreshChanged`): the leaf counts, per
  program, the locations it applied; a block's batch remembers where each answer came from
  (`UniformBatchMemo::location`, up to 64 asks), and while nothing but the leaf applied uniforms since, only
  the answers from locations it applied are asked again (any other apply still keeps nothing). kept= 5306 to
  ~32440 a frame (22 of ~37 answers a draw).
- `setLeaf` assigns the drawable's leaf StateSet only when it changed (a ref_ptr assignment takes OSG's
  reference mutex twice, every culled drawable, every cull); the watch memo has 4096 slots (1024 missed for
  about a third of the geometries and primitive sets: a hash set insert each).

Measured on osg-bench (6 runs each, alternating, laptop under a 2-lane sweep, us a draw, min / median):
the game-like frame 9.80 / 10.16 to 8.41 / 8.58 (-14% / -16%; OSG's traversal 2.92 to 2.11, Scene::draw
5.57 to 4.91, the gathering unchanged 0.9); the frame without reuse 10.61 / 11.14 to 9.00 / 9.27
(-15% / -17%). The same checksums (2e8b1c69cbd07141 and dded6ac813e99c68 over 400 frames).

Expected at the next `OMW_WEBGPU=1` bake (s992 balmora-street with `HARNESS_RENDERER=both HARNESS_GPU=intel`,
an A/B with `HARNESS_WGLEAF=0`, i.e. `?wgleaf=0`, on the same bake), against OT3-1025's expectation: `[gpu] draw traversal: WebGPU
leaves`, `leaves=` about `draws=`, `kept=` most of `same=`, `glSkipped=` lower by ~2 a draw (the builtins'
calls), `osgFinds=` higher only after links; frameMs ~2-2.5 us a draw lower (node's ~1.6 at the browser's
~1.35x): about 17-18.5 ms; **the frame p50 about 33-34.5 ms against WebGL2's 29.9: ~1.1-1.15x, not parity.**
The picture identical (ssim per pair against `?wgleaf=0`, no `[gpu] error`).

What is left, in osg-bench's order (head, game-like, node us a draw): Scene::draw ~4.9 (bindResources: the
texture group's per-draw unit asks, textureSource and bind group lookup when the material changes, the
members' token checks, the ring copy of two ~1.4 KiB blocks), OSG's traversal ~2.1 (the uniform stack's
std::map walk per leaf, modes and attributes, VAO bind, ref_ptr mutexes), the gathering ~0.9 (fillGeometry's
virtual array reads, glStateOf), the submit ~0.7 (the ~4 MiB of uniform blocks a frame: OT3-1025's (a), a
per-draw block, halves it). WebGL2's whole draw traversal is ~9.5 us a draw in the browser (~7 in node's
terms); this frame is ~8.6. Parity needs about another 1.5-2 us a draw, most of it in bindResources.

**Round 7: the texture group, the uniform traffic and the measuring scenarios (OT3-1029, 2026-12-01, unbaked).**
Target: WebGPU frame time at most 0.9x WebGL2's on the same views. Measured first with osg-bench, by
ablation (a build that skips one piece, the output wrong, the time right): on round 6's head the texture
groups cost ~1.1 us a draw of Scene::draw's ~4.8 (the sampler unit asks, the texture on each unit, its
WebGPU texture by hash, the sample type checks, each sampler by hash, a ~13-handle key and the bind group
lookup); the uniform blocks ~2.1 us of bindResources (asks ~1.05, writes plus the ring copy ~1.0) and the
whole "submit" (0.67, the ring upload); the rest of Scene::draw ~1.1. And osg-bench's reflections were
stale: since OT3-1032 (9058ab79) LightBuffer is mat4[32], 2 KiB in BOTH stage blocks, so today's objects
draw writes 2592 + 2368 bytes (5.4 KiB of ring with the 256-byte alignment), ~6.8 MiB a frame at 1477
draws in the bench (`uniformKiB=6803`). The bench now carries today's shaders too:
`tools/osg-bench/reflect-lb32/` (the base's WGSL bake of the corpus, five programs in `pairs.txt`) and
`reflect-shared/` (the same programs after step 3), `node <name>.js <frames> reflect-lb32 BENCH_LIGHTS=32`.
`BENCH_CMDSUM=1` folds every replayed pass call (its name and arguments, handles by stub address) into a
second checksum: bind groups and pipelines carry no bytes, so a byte-identical A/B now also proves the
same calls with the same objects in the same order.

Done (each step committed alone):
1. **Texture groups kept by their sources** (`wg_perf.hpp TextureBindMemo`, `Program::TextureGroupPlan`):
   a texture-only group of the scene pass asks its sampler units in one batch (`uniformsId` with a
   `UniformBatchMemo`, as a block) and finds its bind group by the sources on those units (TextureSource,
   version, size): one hash search. Valid while neither the scene's `texGen` (a texture created or released
   for a source, a cascade slot assigned or forgotten, a cascade array created or retired) nor its
   `bindGroupEpoch` moved; the misses counted resolving it are replayed (`noteRecord`), so the miss counts are
   unchanged. A group holding a post target or the opaque depth copy (their texture changes without a
   version) or a sampler on a unit of its own is never kept. A comparison sampler the GL compiler dropped
   is inactive as any other (`samplerVerdict`). `texMemo=` on the perf line.
2. **A kept batch refreshed in apply order, gone through sparsely**: LocationGenerations keeps its last 64
   applies and the batch an index of its asks by location (`wg_leaf.hpp LocationIndex`, `refreshApplied`:
   the asks refreshChanged answers, each once); the bridge says which asks it answered
   (`UniformBatchMemo::sparse`, `answered[]`) and the scene goes through those and the unfound ones only.
   `sparse=` on the perf line.
3. **The per-draw matrices and the light list in blocks of their own** (`wgsl-prep.mjs SHARED_BLOCKS`):
   `OmwDrawUniforms` (osg_ModelViewMatrix, osg_ModelViewProjectionMatrix, osg_NormalMatrix; group 0 binding
   2, 176 bytes) and `OmwLightUniforms` (PointLightCount, LightBuffer[n]; binding 3, 2064 bytes at n = 32),
   each ONE binding both stages share (the scene merges it, visible to both; a member the vertex module
   already planned at that offset is not planned twice), in a fixed layout (every member declared whenever
   the stage declares one, the array last, highp), so both stages agree byte for byte; a stage declaring one
   of them with another type keeps it in its own block. The block memo (OT3-983) then reuses the light
   list's slice for every draw of its run and the material's for a run of one material; only the 176-byte
   draw block is new each draw. The local WGSL bake (glslang + naga from .tools, the corpus of the last bake)
   translates and validates 130/130 sources and 31 clip variants, 99 programs' stage interfaces checked;
   objects: blocks 416 (vertex) + 256 (fragment) + 176 + 2064 instead of 2592 + 2368.
4. The pipeline and bind group maps hash 8 bytes a step (`wordHash`; fnv1a64 took a byte a step over a
   ~150-byte key on each pipeline-memo miss); the watch memo has 65536 slots (4096 still sent a third of an
   exterior's geometries and primitive sets to the hash set).
5. The measuring half (`_webgpuab.mjs`, s1000/s1001/s1002): each WebGPU shot logs the recording's split
   (`perf: ...`, __omwWgpuPerf), and the sheet logs `speed (OT3-1029): frame p50 webgpu/webgl2 over N
   pair(s): median, worst; target <= 0.9` over the comparable pairs (same engine, pinned view distance,
   same sky: OT3-1013), `webgpu-accept-sky.mjs speedSummary`. A measurement, not a failure.

Byte-identical (steps 1, 2, 4): the writeBuffer and pass-call checksums of the base on scene-bench's
reflections (2e8b1c69cbd07141 at 400 frames; b9f865ae / 05005ee5, 8e73dc54 / bc5e3b05 at 200) and on
today's shaders (c2d23392 / 453a0385, 1681c05b / b4c76505). Step 3 changes the layout by design (no
checksum can match); its proof is the WGSL bake's validation and the scene's generic block path.

Measured on osg-bench (alternating runs, node us a draw, min / median; the laptop under other agents'
load, load average 7-15, so the medians are wide):

| frame | base (a3dfd333) | head | |
|---|---|---|---|
| today's shaders, game-like (reflect-lb32 / -shared, BENCH_LIGHTS=32, 6 runs) | 9.53 / 9.85 | 7.90 / 8.70 | -17% / -12% |
| of which Scene::draw | 5.41 / 5.51 | 4.74 / 4.92 | |
| bindResources | 4.48 / 4.56 | 3.93 / 3.97 | |
| submit (the ring upload) | 1.08 / 1.09 | 0.33 / 0.34 | uniformKiB 6803 -> 1969 a frame |
| gather | 0.81 / 0.89 | 0.76 / 0.89 | |
| OSG traversal (the rest) | 2.19 / 2.33 | 2.03 / 2.44 | |
| same shaders, steps 1, 2, 4 only (reflect-lb32 on both, byte-identical) | 9.53 / 9.85 | 9.06 / 9.65 | bind 4.56 -> 4.25 |
| scene-bench's reflections, game-like (6 runs, byte-identical) | 8.59 / 8.86 | 7.92 / 8.64 | bind 3.81 -> 3.21, Scene::draw 4.88 -> 4.32 |
| scene-bench's reflections, no reuse (4 runs, byte-identical) | 10.10 / 10.13 | 8.65 / 9.30 | -8% median |

Step 1 alone, measured before the others on a quieter machine (6 runs): game-like 8.02 / 8.21 -> 7.59 / 7.89,
Scene::draw 4.83 -> 4.29; texMemo 1475 of 1477 draws.

**Expected at the next `OMW_WEBGPU=1` bake** (s992 balmora-street, `HARNESS_RENDERER=both HARNESS_GPU=intel`;
wgsl/out regenerated by wgsl-bake.mjs as for every bake, so the shared blocks are in it): the perf line
ends `texMemo=` about `draws=` and `sparse=` about 4 blocks a draw; `uniformKiB=` about a third of what
a3dfd333 shows; `submitMs` down by about two thirds. The a3dfd333 bake carries LightBuffer[32], which
round 6's estimate (16-light reflections) did not: on today's shaders the base is ~1 us a draw slower than
round 6 measured. With node's ~1.35x to the browser and 1477 draws, frameMs ~15.8-17.4 ms (base
~19-19.6); with the ~16.2 ms of the frame outside frameMs (88b3e8a1: p50 44.7 - frameMs 28.5), **the frame
p50 about 32-33.5 ms against WebGL2's 29.9: ~1.07-1.12x. Not parity, and not the 0.9x target** (that needs
frameMs ~10.7 ms, ~5.4 us a draw in node terms: ~38% below the head). s1000/s1001 now print the ratio per
pair (`speed (OT3-1029): ...`).

What is left, head on today's shaders (node --cpu-prof, inclusive shares of the measured frame): the uniform
asks, ~2 us a draw (`StateInputs::uniformsId` 18% of all CPU, four batches a draw now: slotUniform, lookup,
nameOf, the remapped projectionMatrix asked every draw), the rest of bindResources ~1.9, OSG's traversal ~2.1
(the WebGPU leaf, applyUniformsFast, ref_ptr mutexes: OT3-1162, the OSG build's OpenThreads atomics are a
pthread mutex, ~6% of all CPU for both renderers), the gathering ~0.9, the replay ~0.05, the submit ~0.35.
Next: answer the draw block's matrices straight from the State (no ask, no token: it is new every draw by
construction), give the leaf's applied uniforms their tokens at apply time (applyThrough knows when a location
changes, and OSG's last-applied list already holds the uniform alive: no SourceToken ref churn), and keep each
drawable's gathered DrawSource between frames. Render bundles (idea 2) and instancing (idea 3) both need the
per-draw block to stop depending on the camera (model and view apart in the WGSL), so they wait for that.

**Round 8: the reference counts, the uniform answers, the draw records (OT3-1029, OT3-1162, 2026-12-01, unbaked).**
Target: WebGPU frame time at most 0.9x WebGL2's on the same views. Round 7 left the head at ~1.07-1.12x
(osg-bench 7.90 / 8.70 us a draw on today's shaders), and 0.9x needed ~38% less per-draw CPU, so this round
was to be structural: a camera-independent per-draw block, render bundles for static runs, instancing, the
matrix block straight from OSG's state, and OSG's reference mutex.

Measured first (osg-bench, node --cpu-prof):
- **OSG's reference counts go through a pthread mutex (OT3-1162).** OpenThreads picks its atomics with
  CHECK_CXX_SOURCE_RUNS; cmake runs those tests through emsdk's node 22, and emscripten 6.0.1's output refuses
  to start below node 24 ("requires node v24.0.0 (detected v22.16.0)": deps/src/osg/build-wasm64's
  CMakeConfigureLog.yaml). The GCC `__sync` test compiled and only its run failed, so OpenThreads fell back to
  `_OPENTHREADS_ATOMIC_USE_MUTEX`: every `osg::Referenced::ref()/unref()` (each ref_ptr copy or assignment) took
  a mutex, ~6.5% of the cull + draw CPU on both renderers.
- **osg-bench's programs were not the game's.** Its GLSL came from the reflections' declarations alone, so three
  of the four objects programs compiled to one WebGPU program behind four osg::Programs; a block's batch then
  changed owner every few draws and 42% of the batches were answered in full. Each of the game's programs has
  its own source: the bench now writes the reflection's hash into its GLSL (`BENCH_SHARED_MODULES=1`: the old
  frame). Every number below is on the new frame, base and head alike.
- With atomic reference counts the frame is ~6.3 us a draw: bindResources ~2.9 (the uniform answers ~1.3:
  StateInputs::uniformsId, slotUniform, lookup, nameOf for ~21 answers a draw), Scene::draw's own derivations
  ~0.5 (the program memo missing as programs interleave, the attribute plan copied into the pipeline key, the
  key encoded and compared, the index list found), the gathering ~0.7, OSG's traversal ~1.2, the submit ~0.4.

Done:
1. **OT3-1162** (`wasm-build/build-osg.sh`): cmake gets the result (`-D_OPENTHREADS_ATOMIC_USE_GCC_BUILTINS:INTERNAL=1`;
   wasm with -pthread has lock-free i32/i64 atomics, which the builtins compile to), and the script refuses a
   staged `OpenThreads/Config` that does not select them. osg::Referenced's layout changes with it: **the deps
   (`OMW_WASM64=1 wasm-build/build-deps.sh osg`) and both engine images must be rebuilt** (not done here; measured
   with OSG built by the new script in a scratch tree).
2. **Apply records** (item 4, "tag uniforms when the leaf applies them"): `LocationGenerations` keeps, per location,
   what the WebGPU leaf applied there last and a value token taken at the apply (`Applied`, `appliedAt`). A kept
   batch's refresh answers each location applied since from that record: the program's value by construction
   (only the leaf applied since, or nothing is kept), its floats or ints as `lookup()` gives them (`valuesOf`).
   No name, slot, list or token search. `applied=` on the perf line (~9 of ~21 answers a draw).
3. **The matrix block without a batch** (item 4): a block whose asks are only the model-view, MVP and normal
   matrices (wgsl-prep's `OmwDrawUniforms`) takes them from `DrawInputs::drawMatrices` (the bridge: `builtin()`'s
   values and the normal matrix's token; a subclass with values of its own says no and is asked). `direct=`.
4. **Draw records** (item 1's "keep each drawable's gathered draw data between frames", the part that needs no
   WGSL change): `VertexBuf::DrawRecord`, two a geometry, keeps what Scene::draw derived (modules and program,
   the vertex buffers read and the constant/instance flags, each primitive's pipeline, index list and instance
   count) with what it derived them from (shader ids and clip variant; the pass's colour and depth formats,
   samples, opaque-alpha mask and conventions; the GL state, every field (`scene_logic sameGlState`); the uploaded
   geometry version; each primitive set's id, version, mode, first, count and instances). A draw that matches
   binds them without the program memo, attribute plan, pipeline key or index lookup. Never for streamed geometry,
   an occlusion query or a dump; stale on any `forgetObject` (`recordEpoch`: modules, programs and index lists go
   only there; pipelines never). `records=` (1475 of 1477 draws in the bench).
5. OpenMW's `projectionMatrix`, asked every draw of every program, is remapped through a front memo keyed by its
   floats and the convention (`ProjectionUniformFront`; the 17-double key was built and the result copied out).

All byte-identical: the writeBuffer and pass-call checksums of the base on the three reflection sets
(reflect-shared 14e93dc3 / 75521245, reflect-lb32 c2d23392 / 2de12b45, scene-bench's 8e73dc54 / 7e2da305 at 200
frames; b7859188 for OT3-1162 at 900).

Measured on osg-bench (6 alternating runs of 900 frames, node us a draw, min / median; reflect-shared,
`BENCH_LIGHTS=32 BENCH_LIGHT_RUN=8 BENCH_ORIENTATIONS=1`; load average 10 falling to 3):

| | round 7 head, today's deps | + OT3-1162 | + round 8 (this head) |
|---|---|---|---|
| frame (frameMs a draw) | 7.00 / 7.11 | 6.13 / 6.30 | 5.51 / 5.83 |
| Scene::draw | 3.98 / 4.03 | 3.78 / 3.92 | 3.09 / 3.29 |
| of which bindResources | 3.13 / 3.20 | 2.86 / 2.95 | 2.47 / 2.61 |
| gather | 0.68 / 0.71 | 0.67 / 0.71 | 0.66 / 0.73 |
| OSG traversal | 1.89 / 1.95 | 1.21 / 1.23 | 1.30 / 1.33 |
| submit | 0.41 / 0.41 | 0.41 / 0.42 | 0.41 / 0.42 |
| cull (outside frameMs) | 1.22 / 1.30 | 0.60 / 0.66 | 0.61 / 0.68 |

-18% a draw (median) from round 7's head. OT3-1162 alone on OSG's own leaves (`BENCH_WGLEAF=0`, the State work
WebGL2's traversal also does; load 12-18): OSG traversal 3.07 / 3.29 -> 2.40 / 2.80 us a draw, cull 1.30 / 1.38 ->
0.67 / 0.76. The projection front memo (5) measured within the noise of a loaded machine.

**Expected at the next bake** (deps rebuilt for OT3-1162, both engine images; s992 balmora-street, `HARNESS_RENDERER=both
HARNESS_GPU=intel`; s1000/s1001 print the ratio): the perf line ends `applied=` about 9 a draw, `direct=` about
`draws=`, `records=` close to `draws=`; `kept=`, `same=`, `uniformKiB=` and the unused/missing counts as before
(the same bytes). With node's ~1.35x to the browser and 1477 draws, frameMs ~11.0-11.6 ms. The ~16.2 ms of the
frame outside frameMs (88b3e8a1) loses the cull's share of OT3-1162 (~0.6 us a draw in node, ~1.2 ms), so **the
WebGPU frame p50 is about 26-26.6 ms: ~0.87-0.89x today's WebGL2 (29.9 ms)**. But WebGL2 gets OT3-1162 too (its
OSG traversal -0.67 us a draw and the same cull: ~2.5 ms), about 27.4 ms, so against it **~0.95-0.97x: parity,
not yet 0.9x**. 0.9x of that needs frameMs ~9.7 ms, ~4.8 us a draw in node: ~17% below this head. These scale
from a bench frame built to look like Balmora; s992's own lines are the evidence.

**Not done, and why** (the brief's structural items):
- **A camera-independent per-draw block** (model and view apart in the WGSL, a per-drawable slot kept between
  frames). With `drawMatrices` the whole matrix block costs ~0.15 us a draw (the MV conversion, one MVP
  product, the normal matrix memo, a 176-byte write): the CPU it could save is that. It would need the model
  matrix, which the cull never hands the draw (a leaf has the model-view; model = MV x V^-1 is another product
  a draw), and the shader would compute V x M in float32 with Morrowind's ~10^5-unit world coordinates, which
  needs the eye-relative translation in two floats (high/low) to keep vertices from jittering: a wgsl-prep change
  in every vertex module and a WG5 rebake, for no node CPU. Its value is to make render bundles possible.
- **Render bundles for static runs.** In the browser the replay is ~0.3 us a draw (one JS call per pass already,
  OT3-1017); the CPU a bundle would save is the recording, and only if a run can be trusted unchanged without
  walking it. OSG keeps no version on a StateSet, a StateAttribute or a uniform list (only a uniform's modified
  count), so a bundle's state can only be checked by applying the run's state, which is the leaf's work now.
  A bundle needs that signal first (an OSG patch that counts StateSet changes, or the bridge watching them).
- **Instancing of repeated meshes.** Consecutive leaves of one StateGraph already skip OSG's apply; merging
  them needs the per-instance model matrices in a storage buffer read by instance index (the same WGSL change).
  The bench rarely has the same mesh twice under one StateGraph (light lists per run of 8, 150 materials), the
  game's share is unmeasured: count consecutive same-StateGraph leaves in s992 before building it.

**What is left for OT3-258 (the default flip)**, head, node us a draw: bindResources ~2.6 (block writes as the
material changes, ~15 members a draw; the texture group; bind group 0 per draw for its dynamic offsets), OSG's
traversal ~1.3 (shared with WebGL2), the gathering ~0.7, the submit ~0.4 (~1.7 KiB of blocks a draw, a third of
it the light list written once per program per light list). Next cuts, measured on osg-bench: per-material
block slices (a frame-local cache by source identity: ~0.3 us a draw estimated), the light list's block shared
across programs (one layout in every program: the bytes), the gathering cached per geometry (~0.2). Then the
bake: s992 / s989 on both renderers with OT3-1162 (the ratio s1000/s1001 print), the visual parity (ssim per
pair, OT3-1012 and OT3-959 await a bake), and the decision.

**Round 9: block slices by content, the per-draw bookkeeping, the projectionMatrix (OT3-1029, 2026-12-01, unbaked).**
Target: WebGPU frame time at most 0.9x WebGL2's, WebGL2 measured with OT3-1162 too (~27.4 ms on balmora-street,
round 8's estimate), and the picture identical. Round 8 left the head at 5.51 / 5.83 us a draw on osg-bench; 0.9x
needs ~4.8. Everything below on the round-8 bench frame (reflect-shared, `BENCH_LIGHTS=32 BENCH_LIGHT_RUN=8
BENCH_ORIENTATIONS=1`, 900 frames), with OSG built with OT3-1162's atomics (the scratch build of round 8), niced,
alternating runs, min / median.

Measured first (an instrumented build: per block, per draw, over the bench's 1477 draws):

| block (objects program) | asks | answered again | written | bytes changed |
|---|---|---|---|---|
| vertex, 416 bytes (material + frame uniforms) | 11 | 4.5 | 3.5 | 88% of draws |
| fragment, 263 bytes (same) | 16.9 | 3.6 | 3.5 | 88% |
| per-draw matrices, 176 bytes (direct) | 3 | 3 | 2 | 100% |
| light list, 2064 bytes | 2 | 1.0 | 1.0 | **48%** |
| texture group | 1.25 | (kept bind group: 100%) | | |

The material blocks are rewritten nearly every draw (the bin is sorted by state: the material changes from one
leaf to the next), and the 2 KiB light list once per program per light-list run (a run spans ~4 programs, each with
its own copy). Same StateGraph as the previous leaf: 156 of 1477 leaves; and the same drawable too (what
instancing would merge): **30 of 1477 (2%)**. The bench's geometries are spread at random, so this says nothing of the
game: the perf line now counts both (`sameGraph=`, `sameMesh=`) for s992 to measure before instancing is built.
Ablations (a build that skips one piece, the output wrong, the time right; 6 runs, load 5-18): the kept texture group
costs ~0.4-0.45 us a draw of bindResources (its unit asks ~0.1, its misses replayed ~0.1, the rest the source reads,
the memo search and the bind); a gather cache (each geometry's streams and primitives kept, no validation at all) at
most ~0.07.

Done (each step committed alone):
1. **Block slices by content** (`wg_perf.hpp BlockSliceCache`, `ValueIdent`): what a block holds is a function of its
   layout and what each member was last written from. The bridge names an answer's source (`UniformValue::source,
   version`: the osg::Uniform and its modified count, on the slot and the apply-record paths); without one, the value
   token names it (a memo's: never another value's); packUniform* writes a member from the values alone and a member
   never written is zero. Each BlockPlan keeps its members' idents (an XOR hash moved per member), its layout's
   interned signature and whether a member is opaque (written from an answer with neither: the block is then never
   cached). A block that wrote something new or has no slice this frame looks for a slice of the frame with its
   layout and idents (direct-mapped, every hit checked member by member, another frame serial never found), binds it
   and takes its bytes into its mirror instead of writing, copying and uploading. That is both "per-material block
   slices" (a material drawn again) and "one light-list block shared across programs" (the shared OmwLightUniforms
   layout is the same signature in every program). The per-draw matrix block and the old one-block layouts (their
   MV/MVP carry no token: opaque) never are. Every source a slice names is alive for the frame: the cull's StateGraphs
   hold the StateSets drawn (each camera is culled once a frame), the programs' applied lists the uniforms applied.
2. **A block's unused names counted per draw, added per name** (`flushUnused`): ~17 noteMiss an objects draw for the
   names the GL compiler dropped; the list changes only when the program sets a name the first time (`setGen`) or the
   block is listed again; added at that point and at the frame's end. The same counters and by-name lines.
3. **A kept texture group's notes replayed once per run of the same notes** (`flushTextureNotes`), likewise.
4. **OpenMW's projectionMatrix kept in a batch answered in the same clip convention** (`UniformBatchMemo::convention`):
   it was a volatile ask (answered on every draw of every program); its value is the program's, so a batch now
   records the convention it was answered in, and a refresh of its location answers it remapped through `lookup()`.
   kept= +1 a draw.

Not taken: the gather cache (~0.07 at most, and a cached stream's data pointer would outlive an array reallocated
without dirty()); a direct-mapped TextureBindMemo (two-way, grown: lost entries under collisions in the host test,
~0.02 to gain); group 0's per-draw offsets (one recorded setBindGroup a draw, ~0.03; dropping it needs the per-draw
matrices in a storage buffer read by instance index: a WGSL change); the per-draw matrix block written without its
compares (~0.05).

Byte-identical where the bytes can be: `CXXX=-DOMW_WGPU_BLOCK_SUM` (new) folds the bytes at every bound slice in draw
order, what each draw's shaders read: base and head give 0c54bccb6fbd66c6 (reflect-shared), b13820c25949cda9
(reflect-lb32) and a41ee5862c1290ac (scene-bench's reflections, light runs of 8; writeBuffer b9f865aee9a312d9 on both,
nothing sliced there), 350b97710fdfdd46 with light runs of 1. On reflect-shared the uploaded bytes differ by design
(fewer: 613 -> 133 MB at 200 frames). The frame counters and by-name lines are the base's (unusedUniforms=25109,
unusedTextures=7385).

Measured (8 alternating runs of 900 frames, us a draw, min / median; load average 6-9):

| | round 8 head (base) | round 9 head | |
|---|---|---|---|
| frame (frameMs a draw) | 5.50 / 5.81 | 4.90 / 5.25 | -11% / -10% |
| Scene::draw | 3.08 / 3.25 | 2.94 / 3.06 | |
| of which bindResources | 2.44 / 2.57 | 2.32 / 2.41 | |
| gather | 0.67 / 0.75 | 0.63 / 0.69 | |
| OSG traversal | 1.29 / 1.37 | 1.16 / 1.36 | |
| submit | 0.41 / 0.42 | 0.09 / 0.09 | uniformKiB 2551 -> 490 a frame |
| cull (outside frameMs) | 0.65 / 0.69 | 0.58 / 0.65 | |

Step 1 carries nearly all of it (the submit, and Scene::draw's ring copies); steps 2-4 are each within the noise of a
shared machine alone (~0.05-0.1 us a draw by the ablations), together ~0.1.

**Expected at the next bake** (deps rebuilt for OT3-1162, both engine images, `OMW_WEBGPU=1`; s992 balmora-street with
`HARNESS_RENDERER=both HARNESS_GPU=intel`; s1000/s1001 print the ratio): the perf line ends `slices=` about two blocks a
draw, `uniformKiB=` about a fifth of round 8's, `kept=` one more a draw, `sameGraph=` and `sameMesh=` (the game's
instancing share: the number this round could not get from the bench). With round 8's model (node x1.35 to the
browser, 1477 draws, the ~15 ms of the frame outside frameMs once OT3-1162 is in): frameMs ~9.8-10.5 ms, **the WebGPU
frame p50 ~24.8-25.5 ms: ~0.83-0.85x today's WebGL2 (29.9), ~0.90-0.93x WebGL2 with OT3-1162 (~27.4)**: the target on
the min, ~0.3 us a draw short of it on the median. Not in the model: the browser's queue.writeBuffer of ~2 MiB a frame
less (the bench's stub only checksums it), which can only help.

**What is left for OT3-258 (the default flip)**: the bake above, then s992 / s989 on both renderers with OT3-1162:
p50 <= 0.9x WebGL2's, p95 no worse, SSIM >= 0.9 per pair, no `[gpu] error`. If the median falls short, the next cuts
by size (head, node us a draw): the kept texture group ~0.3 (its unit asks and source reads: per material, as WebGL2's
texture binds), the direct matrix block ~0.3 (the MVP product, the normal memo, three member writes), Scene::draw's own
~0.6 (record match, the vertex-buffer map, the pipeline and buffer sets), the gathering ~0.65; OSG's traversal (~1.2)
is shared with WebGL2. Instancing waits for s992's `sameMesh=`; render bundles still need a run-validity signal.

**Round 10: where the browser's frame goes (OT3-1029, 2026-12-01, measured on 0b1ef2a7's images).**
The bake of round 9 (`morrowind:webgpu-h0b1ef2a7`, OT3-1162's atomics in the deps) measured s1000 at a median
WebGPU/WebGL2 frame p50 of **1.105** (worst 1.234, dawn-street) and s1001 at 1.114, the pictures the same (SSIM
0.98-0.99), where round 9's osg-bench model said ~0.90-0.93. So this round measured the browser itself.

**The tool: `wasm-build/frame-profile.mjs`** (`HARNESS_WG_PROFILE=<views|all>` on s1000/s1001, any `_webgpuab.mjs`
shot; `HARNESS_WG_PROFILE_S` seconds, default 4). After a shot's ordinary frame sample (its p50 is never profiled), on
the same view: first the engine's own cull and draw times every frame, unprofiled (`?perfstats=1`, `__omwPhase`, read
on each rAF, a new object per engine frame), and the WebGPU perf window; then V8's sampling profile of the page's main
thread (`Profiler.*`, 500 us), a Chrome trace of every process (`Tracing.*` on the browser target: the GPU process's
threads, the compositor) and each Chrome thread's CPU from /proc. `profileSplit` splits the main thread by phase
(`SceneView::cull`, `SceneView::draw`, the rest of `OMW::Engine::frame`, outside the engine) and kind (wasm, named from
the image's `openmw.js.symbols`, which run-harness.sh now copies; the browser's native WebGL / WebGPU calls; the
wasm<->JS crossings; the JS glue; GC; the browser's own native work; idle). Files `<renderer>-<view>.cpuprofile /
.trace.json / .profile.json` beside the PNG; offline `node wasm-build/frame-profile.mjs <prefix>`. Logs:
`~/opentes3-work/logs/wg10-{1,2}.out` (s1000 noon, both renderers, the Arc A750, an idle machine).

**What it found.**
- **The engine's frame is the main thread, flat out, on both renderers.** The engine runs in index.html's
  `pumpFrame` (a MessageChannel task, one a frame): 3.9-4.0 s of every 4.2 s traced; the GPU process is never the
  bound (CrGpuMain ~8.8 ms a frame on WebGPU: Dawn's `Queue::Submit` 4.0 and the command buffer 3.7; ~17.4 on
  WebGL2), the compositor ~0.2. No wait on the GPU, the present or the GPU process shows up: the frame is CPU work in the page.
- **The split, unprofiled (engine timers, ms a frame, mean over ~4 s):**

| view (draws) | renderer | cull | draw (`SceneView::draw`) | rest of the frame | frame mean / p50 |
|---|---|---|---|---|---|
| noon-street (1762) | WebGL2 | 7.95 | 12.26 | 9.86 | 30.07 / 29.59 |
| noon-street | WebGPU | 7.37 | 13.89 (frameMs 14.68) | 10.55 | 31.81 / 30.98 |
| noon-east-up (2296) | WebGL2 | 8.81 | 14.36 | 11.60 | 34.77 / 34.22 |
| noon-east-up | WebGPU | 8.95 | 17.65 (frameMs 18.70) | 12.46 | 39.06 / 38.02 |

  The rest (update, physics, mechanics, Lua, sound, GUI; ~10-12 ms) and the cull (~7.4-9 ms) are the same work on
  both: **~60% of WebGL2's frame is not the renderer's**. WebGPU's extra is the draw (+1.6 / +3.3 ms) and ~0.7-0.9 ms
  of its frame outside `SceneView::draw` (Scene::endFrame at the swap: the submit, the ring uploads). WebGPU's cull is
  0.6 ms cheaper on the street (the recording cull visitor's leaves).
- **WebGPU's draw, ms a frame** (perf window, unprofiled, street / east-up): frameMs 14.68 / 18.70 = the recording
  (`Scene::draw`) 7.37 / 9.62, of which bindResources 4.23 / 5.45; the gathering 2.41 / 3.07; the batched replay 0.76 /
  0.97; the submit 0.48 / 0.77; OSG's own traversal (the WebGPU leaf, `FastState::applyFast`) the remaining ~3.7 /
  ~4.8. **8.3 / 8.1 us a draw, against WebGL2's whole draw at 7.0 / 6.3 us a draw.** The profile's shares agree
  (street, the WebGPU leaf 12.9 of 14.4 profiled ms: applyFast 3.1, recordGeometry 7.0 = Scene::draw 5.5 +
  fillGeometry 1.2 + the rest, the transparent depth copy and its replay 1.0; WebGPU API calls 0.8, wasm->JS crossings
  0.3; the rest is wasm).
- **WebGL2's draw is cheap in the browser, not expensive**: of its profiled 12.9 ms on the street, wasm 8.4 (OSG's
  State::apply with the uniform map searches 5.9, `PerContextProgram::apply` 4.5), the WebGL calls themselves 2.5, the
  crossings 1.1, the GL glue 0.7. Chrome's command buffer makes a WebGL2 call ~0.1-0.2 us: there is no large GL
  overhead for WebGPU to win back, so WebGPU has to beat OSG's own GL traversal in wasm.
- **Why round 9's model missed:** its per-draw cost was right within ~17% (node 5.25 us x1.35 = 7.1, the browser
  8.3), but the game draws ~1760-2300 objects on these views, not the bench's 1477, and the frame outside frameMs is
  17.9-21.4 ms, not 15. With those, the model gives today's 1.06-1.12.
- Not the renderer, both pay it (OT3-1166, not this ticket): OpenAL's `alListenerfv` walks every source
  (`AL.updateSourceSpace`, ~0.7 ms a frame profiled, in `OpenALOutput::updateListener`); `__pthread_mutex_lock` still
  ~0.5-0.7 ms a frame (not OSG's reference counts any more: OT3-1162 is in; called inline from applyUniformsFast,
  CullVisitor::reset, pushModelViewMatrix, createOrReuseRenderLeaf: not attributed yet).

**What 0.9x needs, in these numbers.** WebGPU's frame <= 0.9 x WebGL2's, with the cull and the rest shared:
draw_webgpu <= 0.9 x draw_webgl2 - 0.1 x (cull + rest). Street: <= 0.9 x 12.26 - 0.1 x 17.81 = **9.25 ms** (5.2 us a
draw; today 14.68 with the swap's 0.8); east-up: <= 0.9 x 14.36 - 0.1 x 20.41 = **10.9 ms** (4.7 us a draw; today
18.70). **A cut of 37-42% of WebGPU's whole draw**, ~3.1-3.4 us a draw. The per-draw trimming of rounds 6-9 took ~0.5 us
a draw a round; the pieces left are bindResources 2.4 us, the gathering 1.4, OSG's traversal 2.1, Scene::draw's own 1.8,
the replay and submit 0.7. 0.9x is not reachable by trimming them again; it needs most draws not to be gathered,
applied and bound at all every frame:
1. **A retained draw per leaf** (the largest): a WgRenderLeaf whose StateGraph chain, drawable and program are the
   previous frame's, with every input's version unchanged (the StateSets' and uniforms' modified counts, the textures',
   the geometry's arrays: the change signals the block slices and the draw records of rounds 8-9 already read),
   re-emits last frame's resolved draw (pipeline, bind groups, buffers, index range) with only the per-draw matrix
   block written: no applyFast, no gathering, no asks. What it saves: the gathering 1.4 + most of bindResources (~2.0) +
   most of applyFast (~1.5) = ~4.9 us of 8.3 a draw where it holds, **street frameMs ~14.7 -> ~7.8 ms with 80% of the
   leaves kept, frame ~24.9 ms: ~0.83x WebGL2** (0.9x needs ~65% of the leaves kept). Its risk is correctness: every input that can change without
   a version (OSG's mode and attribute stacks pushed by parents, the light list's runs, a callback editing a uniform in
   place) must invalidate it, so it needs the bench's checksums of rounds 8-9 (block contents, writeBuffer) identical
   with it on, and a counter of kept draws on the perf line.
2. **Render bundles per StateGraph run** on top of it (the replay 0.43 us a draw and the per-draw encoder calls), once
   the per-draw block reads its matrices by instance or a dynamic offset only.
3. The swap's ~0.8 ms: the ring uploads coalesced (one writeBuffer per ring a frame).

**Done this round** (harness-side, no rebake for these): the profile pass above; and the WebGPU A/B scenarios' own
failures on 0b1ef2a7: the ash storm's key was missing from the WG5 corpus because `materialDefines` gave every
alpha-blended soft particle `disableNormals=1`, which ShaderVisitor sets only with the normals target, and the web
never has one (`webSupportsNormalsRT`: postprocessor.cpp nulls `glDisablei` under __EMSCRIPTEN__; no key of either
renderer's capture carries it, the additive particles included). The rule now asks `webSupportsNormalsRT()`, so
'weather particle' and the 'particle*' materials expand to the keys the page asks for (58 of the capture's 60 keys in
the corpus; the other two are multiview_resolve, not on the web); **needs the next OMW_WEBGPU=1 bake's wgsl/out**. The
rain's keys judged
with the ones the page compiled before the state (ShaderManager records a key once a page: the WebGL2 pass booted under
the region's own rain, `boot sky {"next":4}` on wg10-1, and compiled it then; `weatherKeyCheck` `earlier` / `want`,
SKY_STATES `weatherKey`); s1001's cabin views turned from the hull wall (yaw 92: 137 colours) to the cabin's furniture
under the lantern (yaw 170.4, from the ESM's CELL refs; wg10-3 on the same images: 206/203 colours on WebGL2, 219/245 on
WebGPU, s1001 PASS on both, ratio median 1.09); chargen-deck judged by the dim rule (a two-thirds sky view,
200-249 colours over three runs).

**Expected ratio at the next bake: unchanged, ~1.06-1.12** (nothing in this round changes the engine's frame). 0.9x
needs step 1 above, an engine change and its bake.

**Round 11: kept draws (OT3-1029, 2026-12-01, unbaked).** Step 1 of round 10's plan: a leaf whose inputs did not
change since its last full draw is drawn again from what that draw resolved, without applying, gathering or asking
anything; only its matrices are computed. `wg_keep.hpp` (OSG-free, host-tested), the bridge's `keepDraw` /
`completeKeep`, the scene's `KeptDraw` and `Scene::drawKept`. `?wgkeep=0` / `__omwWgpuKeep = false` /
`HARNESS_WGKEEP=0` turn it off.

How it holds:
- **The record.** A full draw of a plain geometry (`osg::Geometry`, `TerrainDrawable`) fills a `KeptDraw` in
  `Scene::draw`: each block's bytes and idents (round 9's), the texture group's bind group and its notes, the
  buffers, pipelines and index lists (round 8's draw record). The bridge then checks that each uniform the blocks
  and sampler units read is the one the leaf's own chain answers its name with (`uniformTop`, OSG's
  OVERRIDE/PROTECTED rule). It keeps that uniform's level, object and modified count, and the program's
  last-applied node for it. A draw that reads a value another draw left in the program is never kept: GL reads
  that value, and it depends on the draw order. Neither is a draw with an unfound member some draw set, a
  sampler unit or texture the state answers otherwise (the opaque depth copy), a bin with a StateSet, or a
  dynamic, particle or query drawable.
- **The check, before anything is applied** (`check`): the link epoch, the geometry's stamp (arrays and primitive
  sets: identity, modified count, size, binding, mode, range), and the leaf chain's structure. Per level that is
  the modes, the attributes (identity, plus the contents the GL state is read from: blend, depth, cull, colour
  mask, polygon offset, clip control, divisor, the program's shaders), the defines, the texture modes, and the
  uniform names with their override values. Each StateGraph's chain is its parent's plus one level
  (`extendChain`), memoized per camera pass in flat tables stamped by serial. Then the texture at the top of
  each unit read, and only the levels that moved: another StateSet or other uniform objects (each source found
  again by name), or other modified counts (each source's count read). OpenMW's light lists are new StateSets
  with new uniforms every frame, so their level moves every frame and the draw is still kept.
- **Addresses are identities only while the object lives.** Everything a record compares by address is held:
  each level's StateSet with its attributes, texture attributes and uniforms, and the geometry's arrays and
  primitive sets (`KeepSlot::pins`). Without that, the bench's fresh light lists came back at the freed addresses
  with the same modified counts, and kept draws read the previous frame's lights. Slots are keyed by the chain's
  structure, the camera and the order within the frame, not by StateGraph, which is another one whenever a
  StateSet of its chain is.
- **One table for one drawable** (finding 1422, OT3-2645). The slots and the geometry stamp live in the drawable's draw
  callback, and OSG copies that pointer with the drawable: `ownCallback` gives a copy its own at its first cull.
- **OSG's state.** A kept leaf still makes OSG's stack moves (a bin inserts its StateSet by the previous leaf's
  depth), but applies nothing. OSG's State diffs lazily against what it last applied, so the next full leaf
  applies its StateSet even under the same StateGraph (`gOwedApply`), and the result is as if each leaf had
  applied. The program's last-applied uniforms are replayed as the full path leaves them (GL's per-program
  values), before that program's next applies or at the frame's end, while the uniforms are alive. The last
  kept draw of a program covers every name it asks.
- **The scene's side** (`drawKept`): every check comes before the first call (epochs, pass formats and
  conventions, the geometry's upload, the textures' versions, unset members still unset, the matrices). Then the
  same calls in the same order as `Scene::draw` makes. The matrix block goes through the program's mirror as in
  bindResources. A material block binds the frame's slice with its idents, else its own copy uploaded. A moved
  member is written into that copy only when no slice holds it (`Block::unpacked`). The frame's miss counts are
  counted as the full path counts them.

Correctness on osg-bench (new options: `BENCH_KEEP=0`, `BENCH_LIGHT_FRESH`, `_ANIMATE`, `_UNIFORM_EVERY`,
`_TEXSWAP`, `_STATE_EVERY`, `_MOVE`, `_HIDE`, `_FRAME_UNIFORM`; `BENCH_CMDSUM=2` is the draws checksum, what each
draw is made with apart from dynamic offsets; `BENCH_SUMLOG` logs each bound block):
- Base, head with keep off and head with keep on give the same block contents and draws checksums on all three
  reflection sets at 200 frames: reflect-shared `0c54bccb6fbd66c6` / `8ec70ba5`, reflect-lb32
  `9ee32326f8bc0b39` / `f192aee5`, reflect `dc49017590274b7d` / `f1682ee5`.
- Keep off and keep on give the same two checksums in every change scenario, alone and all together.
- On the two older reflection sets nothing is kept: their material blocks hold the matrices, answered without
  a source.
- The writeBuffer and pass-call checksums matched base byte for byte with an early build of step 1. Since round 9
  they depend on the heap layout (BlockSliceCache slots by a hash of the uniforms' addresses), so a static
  allocation elsewhere moves them, keep off included. They are not the invariant any more.
- Host tests: `wg_keep_test` (a state change, a texture swap, a light change, an animated mesh, a moving object,
  culled-then-visible; 240 checks). Every `wasm-build/webgpu/test/*_test.cpp` now runs under ASan/UBSan in
  `webgpu-logic.test.ts` (a probe; `OMW_WG_SANITIZE=0` turns them off), all passing.

Measured on osg-bench (reflect-shared, `BENCH_LIGHTS=32 BENCH_LIGHT_RUN=8 BENCH_ORIENTATIONS=1`, 3 alternating runs of
900 frames, median us a draw, SceneView::draw + swap; load 5-10):

| frame | keep off / base | kept (step 1) | + step 1b | kept |
|---|---|---|---|---|
| static (only the camera moves) | 5.26 | 3.42 | 3.13 (-40%) | 100% |
| frame uniforms every frame, a tenth moving, a twentieth animated | 5.71 | | 4.42 (-23%) | 96% |
| + new light lists every frame | 5.57 | 5.27 | 5.02 (-10%) | 96% |

Split of the static kept frame (frameMs a draw): Scene::drawKept 1.29, the bridge (OSG's stack moves, chain,
slot, stamp, check) 1.65, gather 0.03, submit 0.10. Timed per section (each timer adds ~0.08): chain 0.5, slot 0.3,
stamp 0.3, check 0.65, drawKept 1.7. With moved members: check +0.4, values +0.35, the held light lists +0.2
(their deletion moves into the draw: the bench frees them outside the timed frame when they are not held), and the
scene's repacks.

**Expected at the bake** (round 10's model: the browser's draw ~1.66x the bench's per draw, street 1762 draws,
WebGPU frameMs 14.68 of a 31.8 ms frame against WebGL2's 30.07):
- a frame where only the camera moves: frameMs ~8.7, frame ~0.86x;
- with the frame uniforms moving every frame (the sun, the shadow matrices, which sit in every material block):
  ~11.3, ~0.94x;
- with new light lists on most draws as well: ~13.2, ~1.0x.

The game's noon street is between the last two, **~0.94-0.98x: not 0.9x**. The bake's perf line says which:
`keptDraws=` against `draws=`, and `keepMiss=` with `__omwWgpuPerf.keepNone/Epoch/Geometry/Chain/Texture/Uniform/Scene`.
OT3-2277: the line after it, `[gpu] draws not kept a frame: unit=400.0 value=25.0`, gives every leaf drawn in full one
reason (`Unkept` in `wg_perf.hpp`; also `__omwWgpuPerf.unkept`), so with `keptDraws=` it adds up to `leaves=`.

**Step 2 (render bundles) and step 3 (one upload per buffer), not done, and why.**
- **Bundles.** A bundle bakes each setBindGroup's dynamic offsets. Every kept draw's matrix block and, in the
  game, every material block (frame uniforms in it) and lit draw's light block change every frame. A bundle
  could only be reused with each draw's blocks at fixed offsets rewritten in place each frame, ~2.9 KiB a draw
  (~5 MiB a frame), where the frame's slices upload ~330 KiB today.
- **Uploads.** The uniform and vertex rings already upload once per ring buffer at the frame's end (round 9's
  slices cut the bytes). The game's other ~40 writes a frame are geometry re-uploads into scattered arena ranges
  (animated meshes), which a mirror-less arena cannot merge.

What both need, and what turns the frame-uniform case into the static one (~0.86x), is a WGSL layout change:
the frame uniforms (sun, fog, projection, shadow matrices, screen) in one per-frame block shared by every draw,
the material uniforms alone in theirs, and the per-draw matrices read by instance index from one buffer. The
material blocks of kept draws would then stay byte-identical between frames, their slices would be persistent,
and runs of kept draws would have fixed offsets: bundles become possible. That is a wgsl-prep and WG5 corpus
change (every module) plus the scene's block plans, the next round.

**Round 12: the frame uniforms in a block of their own (OT3-1029, 2026-12-01, unbaked).** Round 11's next step.
The sun, fog, projection, view and shadow matrices sat in every material block, so with them moving every frame
every kept draw's material blocks moved: the moved members repacked into the record's copy, and a new slice for
each material each frame.

- **The layout** (`wgsl-prep.mjs FRAME_BLOCK`): group 0 binding 4, `OmwFrameUniforms`, 512 bytes, one fixed layout
  for every program: projectionMatrix, osg_ViewMatrix, osg_ViewMatrixInverse, shadowSpaceMatrix0/1, sun_*,
  osg_Fog_*, clipPlane, gridSize, clusterFar, playerPos, near, far, screenRes, skyBlendingStart,
  maximumShadowMapDistance, shadowFadeStart, osg_SimulationTime, windSpeed, rainIntensity (matrices first, then
  the vec4s: no holes).
  - A member the stage does not declare is a pad of the same type (`omw_framePad_<name>`). So is a member it
    declares with another type, which stays in the stage's own block.
  - Pads are never reflected, so they are never asked or written. Each name is at the same offset in every module.
  - `frameBlockOf` does the split for the bake and for the bench alike.
  - A material block now holds only its material's values: objects.vert 416 -> 80 bytes, objects.frag 256 -> 96,
    terrain.frag 368 -> 208.
  - The WG6 scene needs no change: a binding both modules declare is already one slice both read (round 7).
- **The bake checks the blocks** (`wgsl-bake.mjs checkBlocks`). Every sidecar block is checked against the struct
  naga wrote: its size, and each member at naga's offset (a mat2 under its `omw_m2_` name). Both stages of each
  program must agree on a binding they share. Any problem fails the bake.
  - Host corpus (`permutations.mjs` + `wgsl-bake.mjs`): 240/240 sources and 62 clip variants translate and
    validate; 189 programs' interfaces and blocks match. checkBlocks is also clean on the base's bake.
- **Correctness on osg-bench.** New set: `reflect-frame` (`frame-reflect.mjs`: reflect-shared split by
  frameBlockOf; the four vertex sidecars are byte-identical to the real bake's). New checksum with
  `-DOMW_WGPU_BLOCK_SUM`: the **named contents** checksum. Per bind group it folds the distinct (name, bytes) of
  every reflected member, in the full and the kept path, so it is the same for two layouts that give each name
  the same value.
  - reflect-shared and reflect-frame give the same named checksum in every change scenario: static
    `721c211f6be8c215`, frame uniforms `2862452b4a26bb2a`, every change together `bd8116056ce2f85d`.
  - Keep off and keep on give the same block, named and draws checksums on both sets, in every scenario.
  - Base and head give the same block contents and draws checksums on all three old sets at 200 frames
    (round 11's numbers: reflect-shared `0c54bccb6fbd66c6` / `8ec70ba5`, reflect-lb32 `9ee32326f8bc0b39` /
    `f192aee5`, reflect `dc49017590274b7d` / `f1682ee5`).
  - Host test: `wg_keep_test` frameUniformsEveryFrame (a root uniform set every frame, with new light lists at
    once, then in place). Every host test passes under ASan/UBSan.

Measured on osg-bench (`BENCH_LIGHTS=32 BENCH_LIGHT_RUN=8 BENCH_ORIENTATIONS=1`, 3 alternating runs of 900 frames,
median us a draw, SceneView::draw + swap, load 2-7; base on reflect-shared, head on reflect-frame):

| frame | base (round 11) | round 12 | split of round 12 (scene / bridge+OSG) |
|---|---|---|---|
| static (only the camera moves) | 2.93 | 2.92 | 1.33 / 1.58 |
| frame uniforms every frame | 3.56 | 3.35 (-6%) | 1.31 / 1.93 |
| + a tenth moving, a twentieth animated | 4.07 | 3.80 (-7%) | 1.64 / 1.99 |
| + new light lists every frame | 4.79 | 4.71 (-2%) | 1.78 / 2.80 |
| keep off (every draw in full) | 5.29 | 5.06 | 3.00 / 1.29 |

(Today's absolute numbers are lower than round 11's table, 5.26 / 3.13 static: another machine load, same code.)

- **The scene's share** of a kept draw is now the same with the frame uniforms moving as without (1.31 against
  1.33 us): no material block moves.
- **What is left is the bridge's.** A kept draw still finds its root level moved and hands the moved member on
  (~0.35 us a draw in the bench). Timed: the level loop ~+0.2 us, the moved values ~+0.18 us.
  - A per-pass memo of the moved level's counts was tried: one read per list of uniforms, ~100% hits, exact
    by comparison. It was no faster (3.46 -> 3.70 us), so it was dropped. The cost is not the counts read; it is
    each record handling its own frame sources.
  - Packing the records' (uniform, count) pairs did not help either.
  - The fix is structural: a kept draw whose frame block's sources are all the camera root's should not carry
    them at all. The frame block would become the pass's slice, keyed by the root StateSet and its version hash,
    checked once a pass and not once a draw. That needs the record to say which block is the frame's, and the
    check to skip those sources.

**Step 2 (per-draw matrices by instance index) and step 3 (render bundles, OT3-1017): not done.**
- **Instance index.** In the browser it would save the one setBindGroup(0) a draw that the draw block's offset
  forces. But the encoder calls are already replayed in one JS call a pass (the pass command batching), the bench's
  replay is 0.04 us a draw, and the browser's was 0.43 us for everything.
  - It needs `@builtin(instance_index)` in every vertex module, plus a flat varying for the fragment stages
    that read osg_NormalMatrix (one more inter-stage slot, of 16).
  - It cannot apply to instanced draws: groundcover's per-instance attributes start at firstInstance.
  - It does not pay before bundles.
- **Bundles** bake each setBindGroup's dynamic offsets. With round 12 a kept draw's material blocks no longer
  change, but their slices still come from the frame's ring, so their offsets change every frame. A bundle
  needs:
  - persistent slices for unchanged blocks, not ring slices;
  - each record's matrix block at a fixed place, rewritten each frame (176 bytes a draw, ~250 KiB a frame);
  - the frame block at a fixed place per pass;
  - light-list blocks at fixed places, rewritten when their list changes (most lit draws, every frame in the game).
  These are scene memory-layout changes (a persistent block arena beside the ring). What they buy is the
  browser's replay, ≤ 0.43 us a draw, ~0.75 ms a frame on the street.

**Expected at the bake** (round 10's model: the browser's draw ~1.66x the bench's per draw, street 1762 draws,
WebGPU frameMs 14.68 of a 31.8 ms frame against WebGL2's 30.07):
- a frame where only the camera moves: unchanged, ~0.86x;
- the frame uniforms moving: frameMs ~11.3 -> ~10.7, **~0.93x** (round 11: 0.94x);
- new light lists on most draws as well: ~13.2 -> ~13.0, ~1.0x.

The noon street sits between the last two: **~0.93-0.97x, not 0.9x yet.** The bake's perf line shows which.
Read `keptDraws=` against `draws=`, and `slices=` (the frame block bound from the pass's slice). The next
round's largest pieces are the light lists' refind and repack, and the frame sources carried per record.

**Needs:** an OMW_WEBGPU=1 engine bake with wgsl/out regenerated (`permutations.mjs` + `wgsl-bake.mjs`). The
bridge's and the scene's code are unchanged apart from the checksum, which is built only with
`-DOMW_WGPU_BLOCK_SUM`. The modules and sidecars carry the new layout.

**Round 13 (2026-12-01, unbaked): the frame and light-list blocks shared by kept draws.** Round 12 left each
kept draw carrying its frame sources: the root level moved every frame, so every record looped over that
level's sources, found them moved, and handed them to the scene, which updated its idents and looked up a
slice. That cost ~0.35 us a draw. Fresh light lists cost the same again, plus a refind and a repack of a
2 KiB block per draw.

- **What is shared** (`wg_keep.hpp Shared`, `OmwWgpu::KeptShared`). A kept draw's frame block (group 0
  binding 4) and light-list block (binding 3), when every member is answered (no unset name: GL would read
  the program's last value), are shared. The scene marks the block `shareable` when it records it. The
  bridge's `shareKeptBlocks` (in `completeKeep`, before the sources are sorted) joins the record to an
  entry keyed by the block layout and the StateSets its sources resolve at. The entry must be in sync, with
  the same sources in the same order and the same idents member by member (the same bytes, the rule
  `BlockSliceCache` already relies on). Otherwise a new entry is made from the record (`Scene::shareKept`).
- **The record.** Its shared sources sort after its own and leave every level range (`levelStart`). check()
  then brings each shared block to the chain (`Shared::inSync`: three compares per level; else
  `KeepOps::syncShared` runs `sync`, which re-finds by name or reads counts as check() does). The moved
  values reach the scene once (`KeptShared::moved`: idents, `gen`). The replay reads a shared source's
  current uniform (`Record::current`). A remapped projectionMatrix that moves, or a name that is gone,
  invalidates the entry, and every record sharing it refuses, as a record's own source would.
- **The scene.** `drawKept` binds a shared block from its cached slice while `sliceSerial == frameSerial`
  and `sliceGen == gen`. Otherwise it finds a slice in `BlockSliceCache`, or packs the moved members and
  writes one, once for all sharers.
- **Light lists.** OpenMW's light lists are new StateSets every frame, one per set of lights. The first
  draw of a list in a pass moves its entry to the new StateSet, and the rest find it in sync: one sync a
  list (osg-bench: ~40 a frame, against 1418 draws). An entry already read in this pass (`Shared::seen`)
  that a record finds on other StateSets is being pulled between two lists. In the bench, a kept slot
  (keyed by drawable and order) is drawn by another instance of a geometry shared by 2 objects when
  objects are hidden. Refusing that record took BENCH_HIDE=4 from 1292 to 751 kept draws. So the record
  moves instead (`rejoinShared`): to the entry of its own StateSets by key, or to a copy of the old entry
  synced to them. That copy is exact, because sync re-reads every source that differs. Kept counts are
  now base's in every scenario.
- Entries are held by the records (`KeepSlot::shared`) and pin their levels' StateSets and uniforms.
  Unheld entries are swept every 64 frames.

Correctness (osg-bench `-DOMW_WGPU_BLOCK_SUM`, 240 frames, the 11 change scenarios of `sums.sh`): base and
head give the same block contents, named and draws checksums on reflect-frame (where sharing applies) and
on reflect-shared (where it does not). Keep off and on are the same on both, and the kept counts are equal.
Host test: `wg_keep_test` `sharedFrameBlock` (two leaves share the root's sources, one sync for both a
frame, the record's own light level still moved on its own, a root found again, a projection move and a
lost name refusing). 347 checks, under ASan/UBSan.

Measured on osg-bench (round 12's protocol: `BENCH_LIGHTS=32 BENCH_LIGHT_RUN=8 BENCH_ORIENTATIONS=1`, 3
alternating runs of 900 frames, median us a draw, SceneView::draw + swap, both on reflect-frame, load 5-12
from other agents: read the ratios):

| frame | round 12 (base) | round 13 | |
|---|---|---|---|
| static (only the camera moves) | 3.71 / 3.85 | 3.34 / 3.53 | noise: no source moves |
| frame uniforms every frame | 3.96 / 4.19 | 3.58 / 3.73 | -10..11%, now the same as static |
| + a tenth moving, a twentieth animated | 4.48 / 4.64 | 3.88 / 4.16 | -10..13% |
| + new light lists every frame | 5.45 | 4.61 | -15% (one sync a list, not a draw) |
| keep off (every draw in full) | 6.09 | 6.10 | unchanged |

(Two sessions, first with the frame block only, the second with the light lists too. The bridge+OSG
share with light lists fell 3.07 -> 2.65 us.)

**Expected at the bake** (round 10's model as in round 12: the browser's draw ~1.66x the bench's, street
1762 draws, WebGL2 30.07 ms):
- the frame uniforms moving: -0.38 us a bench draw, frameMs ~10.7 -> ~9.6, **~0.89x**;
- new light lists on most draws as well: -0.84 us, ~13.0 -> ~10.5, **~0.92x**.

The noon street sits between them: **~0.89-0.92x, at the 0.9x target or just short of it.** The bake's
perf line decides. `keptDraws=` against `draws=`, and `slices=`, should rise: every kept draw's frame and
light blocks bind a slice.

**Not done: the persistent block arena (render bundles).** The frame and light blocks are now one slice
each per frame, which is what bundles need for them. Bundles also need the material blocks in persistent
slices and each record's matrix block at a fixed place. Round 12's list stands; the browser's replay
(≤ 0.43 us a draw) is what it would buy.

**Needs:** an OMW_WEBGPU=1 engine bake (bridge and scene C++). No WGSL change: the round 12 bake output is
unchanged.

**The acceptance walk: s992-webgpu-walk (OT3-966, 2026-11-28, written, never run).** One scenario,
run once per renderer pass, so the same walk is shot on both:

```
# after an OMW_WEBGPU=1 TEST_HOOKS=1 engine bake (morrowind:webgpu-<tag>) and the tier2 peer:
SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
  HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s992" LOG=<file> bash ci/jenkins/run-harness.sh
```

Two retail players (A walks, B watches) at hour 23 with the clock frozen and the sky forced Clear:
Seyda Neen; A runs across the region line -2,-8 (Bitter Coast) -> -2,-7 (Ascadian Isles) under B's
eyes; the strider to the Balmora port (-3,-3), B following on the party offer; Balmora at night;
through the door of Caius Cosades' house (an interior) and back out. Both passes assert the
movement facts (the server's `player.cell_change` for every leg, B's puppet of A moving with A and
converging). At eight fixed views (`wasm-build/webgpu-walk.mjs`; since 2026-11-28 absolute camera poses read back
with look-ab.mjs `poseCheck`, first person, the other client snapped to a fixed subject spot, so a pair is the same camera) a PNG
`harness-out/webgpu-walk/<renderer>-<view>.png` and displayed-frame p50/p95. The WebGPU pass also
fails on `[gpu] error type=`, any `[gpu] ... not recorded`, `[gpu] device lost`, the renderer
decision re-read at the end failing `rendererVerdict` (fallback, software adapter, wrong vendor),
and frames dropped (the device not running, or more than 10 % of a view's rAF ticks presenting no
WebGPU frame, `_omw_webgpu_frames`). When both passes are on record for one engine
(`<renderer>.json`, engine stamp = play/openmw.wasm size + mtime), the second writes
`harness-out/webgpu-walk/index.html`: WebGL2 | WebGPU | heat map per view, with ssim and the
differing share, for a person to judge (not a verdict). s989 with MEASURE_SCENES stays the
measurement; s992 is the walk WG6's acceptance names.

**Same picture on both passes (OT3-966, 2026-11-30).** The webgpu-b7c6786 run (WebGPU pass all
eight views, WebGL2 pass stopped at the Balmora port on the OT3-1006 wedge) paired three views, and
they were not one picture: the WebGL2 client joined while the Bitter Coast turned to Rain
(`weather applied: bitter coast region current=0.0 next=4.0`), the forced Clear queued behind the
transition, and the fixed 60 s wait shot seyda-street and region-south in the rain beside WebGPU's
stars; and each pass ran at the view distance its own frame time earned (OT3-1008). s992 now waits
for the sky each client draws (`awaitSky` on the OT3-249 `skyWeather` mirror, at the start and
before every exterior view; `S992_SKY_S`, default 180 s), pins the tier's ceiling view distance on
both clients (`vdpin:max`), hides the page's top-centre notes for the shots (the pointer-lock hint
covered every WebGPU view after the strider click), and records each shot's sky, view distance and
missing-texture magenta (`image-diff.mjs warningMagenta`: OpenMW's warning image is (255,0,255);
0 pixels in all 157 shots of that bake). The pass that pairs fails a pair shot under two skies or
at two view distances, or with more magenta on WebGPU than on WebGL2 (`webgpu-walk.mjs
pairVerdict`): "no missing/purple textures" is a verdict now; fog and lights stay the by-eye part
of the sheet (`S992_PARITY_GATE=1` makes s989's ssim/differing thresholds a failure too).

**Terrain composite maps (2026-11-24, OT3-248), written, unbaked.** A distant terrain chunk (chunk
size >= 1 cell: the far ring) samples a composite map, an imageless 512x512 RGBA8 `Texture2D`
(chunkmanager.cpp `createCompositeMapRTT`) that `CompositeMapRenderer::compile` fills with the
chunk's layer passes (`terrain_composite` with blendMap 0/1, one textured clip-space quad per pass).
Bake #6 logged `[gpu] not recorded: N7Terrain20CompositeMapRendererE`: the WebGPU texture was never
written, so the far ring sampled zeros (black). Now:
- The bridge draws `CompositeMapRenderer` through its own `drawImplementation`, so the GL renderer's
  time budget (target frame rate, 2.5 ms minimum) and its immediate/compile queues decide what is
  compiled each frame on both renderers. `compile()` hands each map to
  `Terrain::WebGpu::compileCompositeMap` (one `#ifdef OMW_WEBGPU` hook, before the FBO setup;
  false on WebGL2), which records the remaining passes into the map's WebGPU texture in one render
  pass (cleared on the map's first pass, as WebGL zero-initialises the RTT; loaded when resumed),
  with no depth attachment (the GL FBO has none). The composite camera opens no canvas pass.
- `terrain_composite.vert` has no projection (`gl_ModelViewMatrix * gl_Vertex`), so the texture
  pass's y flip goes into the model-view matrix the draw gets (`flipClipYColumn`, host-tested): the
  map keeps GL's row order like every other render target.
- Once a map is finished, its mip chain is rebuilt from level 0 (`Scene::generateMips` ->
  `post::encodeMipmaps`: one render pass per level, a linear 2x2 box), as OT3-917 does with
  `glGenerateMipmap` on WebGL2. Only composite maps (`TextureSource::fillsOwnMips`, set by the bridge
  for the textures it has compiled) get a mip chain; every other render target keeps one level.
- The passes `compile()` releases stay referenced until the frame's submit
  (`Recorder::keepUntilSubmit`): their blendmap textures would otherwise be destroyed
  (`forgetObject`) while this frame's commands still use them.
- WGSL: `terrain_composite` blendMap 0 and 1 are in permutations.mjs (material.cpp createPasses), so a
  normal `wgsl-bake.mjs` run covers them; nothing to add to captured-keys.txt.
- Texture matrices (OT3-923, both renderers): GLES has no texture matrix and OSG's `TexMat::apply`
  does nothing there, so the web shader rewrite turns `gl_TextureMatrix[n]` into `mat4(1.0)`, except
  for the units a permutation lists in its `textureMatrixUniforms` define: those read the flat
  uniform `osg_TextureMatrixN` (glesrewrite.hpp `replaceTextureMatrixUnits`). The terrain lists
  "0,1" (terrain and terrain_composite) and sets both uniforms on every pass, identity where desktop
  sets no TexMat (material.cpp `TexMatUniform`, shared per matrix): the layer tiling (`LayerTexMat`)
  and the blendmap nudge (`BlendmapTexMat`). Before it every layer texture was stretched once over a
  whole chunk. The sky lists "0" for the clouds' scrolling (identity on the sky root, CloudUpdater
  sets its own). Objects (OT3-924): ShaderVisitor lists the units of a drawable's textures that
  carry a TexMat (NIF UVController: lava, waterfalls, magic effects; NiTexturingProperty/BS UV
  transforms), only on those drawables, so every other object's program is unchanged; UVController
  animates its own `osg_TextureMatrixN`, a static TexMat gets a static one beside it, and the NIF
  loader gives a UV-animated node an identity TexMat at load so the visitor sees it.
  permutations.mjs carries the UV-animated object materials (`OBJECT_TEXMAT_MATERIALS`).
  The WebGPU path needs nothing of its own: the uniform is an ordinary loose mat4 the bridge reads
  from the state; a regenerated `wgsl/out` carries the new terrain and sky modules.

**Depth-stencil render targets (2026-11-28, OT3-248).** An engine RTT with a depth-stencil format
(`GL_DEPTH24_STENCIL8` -> `depth24plus-stencil8`) is sampled through a DepthOnly view, and that view
names the aspect's format (`sampledViewFormat`: depth24plus, depth32float); the attachment view keeps
both aspects and the texture's format. The 17eabffd s988 capture logged "The view format
(Depth24PlusStencil8) is not compatible with TextureAspect::DepthOnly": the view, every bind group
made with it and each such frame's command buffer were invalid (42 and 59 lost frames in a one-minute
capture of the two clients).

**Instanced draws: groundcover (2026-11-28, OT3-248).** `mwrender/groundcover.cpp` draws each grass
chunk instanced: every primitive set has `setNumInstances(n)`, and generic arrays 6 and 7 (`aOffset`,
`aRotation`, n elements each) are read once per instance under an `osg::VertexAttribDivisor(6/7, 1)` on
the chunk's StateSet. The bridge reads each generic array's divisor from the applied state
(`attribDivisor`, `VERTEX_ATTRIB_DIVISOR` for that index); the scene interleaves divisor-1 arrays into a
fourth vertex buffer, `PerInstanceBuffer`, stepped per instance (`streamRate`; a divisor above 1 has no
WebGPU equivalent, is used nowhere, and skips the draw with a log line). In an instanced draw the
one-element per-draw (BIND_OVERALL) and constant inputs are bound with stride 0
(`vertexBufferStride`): with their element stride, instance 1 read past the one element, which WebGPU
rejects (the draw, and the frame's command buffer). The instance count is clamped to the shortest
per-instance array (`drawInstanceCount`). Before this, `aOffset`/`aRotation` were interleaved per
vertex, so vertex i read instance i's offset and every instance drew the same mangled mesh; retail
Morrowind has no groundcover, so only grass mods (`groundcover=` in the page's content stack) see it.
The groundcover permutations are in permutations.mjs since WG5 (no wgsl/out change).
Until finding 1351 none of them was ever used: the baked fade distance was not the engine's float product, the page
logged a miss and went to WebGL2, where the divisor landed on another mesh's vertex array object.

`Debug::DebugCustomDraw` is skipped on purpose (no log): it draws only what
`DebugDrawer::drawCube/drawSphere/addLine` queued, and nothing in this tree calls them (no caller of
`RenderingManager::getDebugDrawer`; the collision/navmesh/pathgrid views are ordinary geometry), so
on WebGL2 it draws nothing either. A future caller must record it in the bridge's `record()`.

### WG7 (OT3-249) sky and weather

1. `skyutil.cpp:82`: quads/fans to an indexed triangle list (6 indices per quad) for sun, moons,
   flashes, on both renderers (harmless on WebGL2, one code path).
2. The six `syncSkyMaterialUniforms` sites (`skyutil.cpp:118-536`) write the material block of
   group 1 instead of `osg_FrontMaterial` uniforms on WebGPU.
3. Precipitation (`skyutil.cpp:1059-1072`, osgParticle): a per-frame ring vertex buffer sized for
   the max particle count, `writeBuffer` per frame, no buffer creation after warm-up.
4. Paused-chargen sky (`renderingmanager.cpp:359`) needs no change beyond 1-3; verify.
Risk: low once WG6 exists.

**Implemented (2026-11-16) on the WG6 path, unbaked and never run.**
- Sun, moons, flashes: `skyutil.cpp:82` stays as it is (a 4-vertex `TRIANGLE_FAN` on the web, so
  the default engine is untouched); the recorder indexes every fan/quad/polygon as a triangle list
  (`convertIndices`), so no sky-specific geometry code is needed. The BIND_OVERALL white colour
  array of those quads is read through the per-draw (instance-step) vertex buffer.
- Sky material: the six `syncSkyMaterialUniforms` sites already publish plain uniforms
  (`skyMaterialEmission`, `skyMaterialDiffuse`); they reach the WGSL blocks by name through the
  uniform map like any other uniform. No change.
- Precipitation and every other `osgParticle::ParticleSystem` (rain is a `NifOsg::ParticleSystem`
  with FIXED alignment, sky.cpp:393): live QUAD particles become 4 vertices each (position,
  colour x current alpha, tile texcoords), streamed through the scene's per-frame vertex ring;
  the index list depends only on the particle count. No buffer is created per frame (the ring
  grows only in a frame that fills it, logged `[gpu] vertex ring full: chained buffer`, and is
  one buffer again from the next frame, `[gpu] vertex ring grown`; OT3-967).
- Paused chargen (`renderingmanager.cpp:359`): nothing WebGPU-specific; to be checked in the walk.

**2026-11-27 (OT3-249, second pass), unbaked:**
- **Sun flash and sun glare (occlusion queries).** `skyutil.cpp` fades and scales the sun flash
  and the full-screen glare by `OcclusionCallback::getVisibleRatio` = visible / total pixels of two
  `osg::OcclusionQueryNode`s on the sun quad (the "visible" one at the far plane with the depth test,
  the "total" one without). On WebGPU OSG's `QueryGeometry::drawImplementation` (GL_SAMPLES_PASSED)
  never runs, so both counts stayed 0 and neither flash nor glare was ever drawn. WebGPU has
  occlusion queries, but they only promise zero / non-zero per query (D3D12 and Metal are binary),
  so the **substitute** is: the bridge (`recordQuery`) draws each query quad as a 4x4 grid of cells
  (`scene_logic occlusionGrid`), one WebGPU occlusion query per cell, in a query set every scene pass
  carries; the frame resolves the queries into a MapRead buffer (3 readback slots, `OcclusionBook`)
  and the `mapAsync` callback tallies, per (QueryGeometry, camera), the cells with a passing sample.
  That count is written where `getNumPixels` reads it (`TestResult::_numPixels`; OSG's `_init`/
  `_active` untouched), so the ratio keeps a 1/16 resolution (the query pass discards the texels
  outside the sun disc, so those cells count in neither query). Latency is a frame or two, as OSG's
  own (it re-queries every 5th frame). The "visible" query's `glDepthRange(far, far)` is applied as
  the viewport's min/max depth for that draw (`viewportDepthRange`, restored after), and the query
  takes its depth state from the OQN's own StateSet (`applyQueryDepth`): the web-only OVERRIDE
  Depth on the sky root (sky.cpp) would otherwise replace both queries' depth set-ups.
  **WebGL2 never draws the flash or the glare either**: the wasm OSG is built for GLES3 with
  `OSG_GL3_FEATURES 0`, so `isARBOcclusionQuerySupported` is false and `QueryGeometry` issues no query
  (WebGL2 only has `ANY_SAMPLES_PASSED`): OT3-925. On this point WebGPU matches desktop, not WebGL2.
  OT3-925 gives WebGL2 the same 4x4 grid behind `[Video] web sun glare` (on by default since
  2026-11-30, `?sunglare=0` turns it off): skyutil.cpp's web-only `GridQueryGeometry`, cells from `mwrender/sunquerygrid.hpp`
  (host-tested against `occlusionGrid` in `webgpu/test/sun_query_grid_test.cpp`). The bridge still
  records it as any `osg::QueryGeometry` (it keeps the 4-vertex quad), so WebGPU is unchanged.
- **Particles, checked against `osgParticle::ParticleSystem::drawImplementation`** (the corner offset
  is the full current size times sqrt(level of detail); corner order and texcoords were right):
  billboards now use the system's scale reference frame (WORLD_COORDINATES, osgParticle's default,
  divides by |MV*align|^2, so a scaled NIF emitter is no longer drawn too large) and its align
  vectors; a rotation turns the align vectors about local x, y and z before the modelview (as `R.makeRotate`
  does; the ripples turn about z, rain about x by the wind: OT3-2056); QUAD_TRIANGLESTRIP, HEXAGON and USER draw
  as quads as in osgParticle (only POINT/LINE are skipped); the level of detail and a sorted system's
  visibility distance are honoured. A `NifOsg::ParticleSystem` binds its constant normal
  (0.3, 0.3, 0.3) as GL does (`particle.cpp drawImplementation`); without it the lit particle shaders
  normalized a zero normal. **Depth sorting is reproduced**: `ParticleSystem::update` sorts the
  particle array in place during cull (SORT_BACK_TO_FRONT on every NIF system) and the bridge walks
  the array in order.
- **Weather particle permutations.** sky.cpp gives every precipitation system `simpleLighting`
  (rain and the NIF snow/ash/blight effects) and `particleOcclusion`, whose define stays 0 with
  `[Shaders] weather particle occlusion = false`. `permutations.mjs`'s only weather entry had
  `particleOcclusion=1` and no `simpleLighting`, a key no system produces, and no capture held one,
  so rain and the weather effects had no module. It now lists rain (no soft effect) and the NIF
  effects (soft; plain, additive, alpha-tested). **wgsl/out needs regenerating.** Inferred from
  shadervisitor.cpp: confirm with a `?shaderlog=1` capture in rain and in an ash storm.
- Paused chargen (`renderingmanager.cpp:359`): the seeded sun light is an ordinary uniform the bridge
  reads; nothing WebGPU-specific.

**Remaining for WG7**: the acceptance walk (dawn, noon, night, rain, ash storm, the chargen
boat) side by side with WebGL2 on an `OMW_WEBGPU=1` bake; a `?shaderlog=1` capture in rain/ash
storm to confirm the weather keys (`--add-capture`); POINT/LINE particle shapes (unused by OpenMW).

**The acceptance scenario: s1000-webgpu-sky-weather (2026-11-30, written, never run).** Run once
per renderer pass on one bake, s992's way (the shared browser half is
`mp-scenarios/_webgpuab.mjs`, the plan and verdicts `wasm-build/webgpu-accept-sky.mjs`, pinned by
`server/test/webgpu-accept-sky.test.ts`):

```
# after an OMW_WEBGPU=1 TEST_HOOKS=1 engine bake (morrowind:webgpu-<tag>) and the tier2 peer:
SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
  HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s1000" LOG=<file> bash ci/jenkins/run-harness.sh
```

One retail client at the Seyda Neen start (booted with `?shaderlog=1`, clock frozen, first
person) shoots fixed absolute views in six states: dawn (6), noon (12), night (23) in Clear, then
rain, thunderstorm and ash storm at noon (each forced as the character's own sky; a shot 8 s into
the rain and ash transitions, a lightning watch in the thunderstorm). A new character then leaves
the prison ship by the hatch: the sky from the deck, and with the race window open (the sky band
above it must be drawn). Multiplayer never pauses for a menu, so the single-player paused-chargen
sun (`renderingmanager.cpp:359`) is not what this shows. Both passes fail when rain or ash records
no weather particle permutation, or one the WG5 corpus lacks (the inferred keys confirmed or
refuted; the keys and the whole capture are kept for `--add-capture`); the WebGPU pass also fails
on an objects `[gpu] wgsl miss` or a `[gpu] vertex ring full: chained buffer` while the
precipitation holds (the particles stream through the one reused ring), plus s992's fault, drop
and renderer checks. `harness-out/webgpu-sky/index.html` is the sheet for the by-eye match.

**First run (webgpu-b7c6786, Arc, both renderers, 2026-11-30): failed the same way on both.**
None of it was the WebGPU renderer; the fixes are in OT3-249 and OT3-1009:
- *Not a rendered scene* (dawn-east-up, dawn-street, rain-south-up, ash-south-up): real, dim
  frames (190-197 colours at 4 bits, 13-30% one colour at 5 bits). Dawn and the storms are now
  judged by isScene's dim rule (the night's). A void still fails it (above 90% one colour).
  south-up looked into the porch beside the spawn, so the up view is now east-up, over the street.
- *No weather particle permutation in ash*: the ash storm never came. The cfgs had no
  `Weather_Ashstorm_*`/`Weather_Blight_*` fallbacks, so the transition delta was 0 and the
  transition never ended (OT3-1009, a live-game bug). The scenario now waits for the drawn sky:
  world.lua mirrors `skyWeather`, and `_webgpuab.mjs` has `awaitSky`.
- *Chargen timeout*: the cell mirror lower-cases interiors ("imperial prison ship"). The leg
  waited for "Imperial Prison Ship" and never matched it. It now waits for the lower-case name.
  s905 has the same comparison.

### WG8 (OT3-250) water

1. Reflection/refraction RTT cameras (`water.cpp:270-287, :365-378`) on WebGPU render targets.
2. Clip plane: with `clip-distances` (optional feature) emit `@builtin(clip_distances)` from the
   vertex stage via a `useClipDistances` define; otherwise keep the `useGLES` uniform-discard path
   (`objects.vert:65-102`).
3. Ripples: `ripples.cpp:108-150` already chooses compute vs fragment; on WebGPU take the compute
   path (`core/ripples_*.comp`, workgroup 16x16) through the WG5 bake, storage textures rgba16float;
   log `[gpu] ripples: compute`.
Risk: storage-texture format support (rgba16float is core for storage).

**Implemented (2026-11-16) on the WG6 path, unbaked and never run.**
1. Reflection/refraction: any camera with FBO texture attachments (the water RTT cameras through
   `SceneUtil::RTTNode`) records into those textures as its own render pass: colour and depth
   textures are created as render attachments (rgba8/rgba16f/depth formats per
   `renderTargetFormat`, clamped by `rttExtent`; depth targets without `CopySrc`), a renderbuffer
   depth gets a scene-owned depth texture. Texture passes flip y (rows in GL order, the convention
   WG9-WG12 assume), so the water shader samples them unchanged. `water.cpp` is untouched.
2. Clip plane: the bridge flags a pass whose camera stateset carries `clipPlane` (water.cpp's
   emscripten uniform). With `clip-distances` on the device, the vertex module is looked up as its
   `.clip` variant first (`<hash>.vert.clip.wgsl`, which must write `clip_distances[0]` =
   passClipDist; **the WG5 bake has to emit these**); without the feature or the variant, the
   WebGL2 module and its fragment discard run. Logged once: `[gpu] water clip plane:
   clip-distances|discard`. OT3-3573: the page keeps the feature from the engine on phone chips, on Android and on a card that
   has refused such a shader (`omwGpuNoClip`; `?wgclip=0|1` decides it by hand).
3. Ripples: `RipplesSurface` is recorded as two compute dispatches (blobber into texture 1 from 0,
   simulate into 0 from 1, 64x64 workgroups of 16x16 over 1024x1024 rgba16float storage
   textures), with the frame's `positions/positionCount/offset` stateset and
   `osg_SimulationTime`; logged `[gpu] ripples: compute`. The modules are hand-translated WGSL in
   `wasm-build/webgpu/wgsl/templates/core/` with `.reflect` sidecars (WebGL2 never compiles the
   `.comp` GLSL, so the bake cannot), preloaded at `/resources/shaders/wgsl/templates`; the host
   test checks the sidecars against the WGSL bindings and the GLSL uniform layout.
   `imageLoad` out of range reads 0 in GLSL; the WGSL bounds-checks to match. Reading a storage
   texture (`texture_storage_2d<rgba16float, read>`) needs the WGSL
   `readonly_and_readwrite_storage_textures` language feature (Chrome 124+). `ripples.cpp` is
   untouched (private members reached by explicit instantiation).

**2026-11-27 (OT3-250, unbaked):**
4. The WG5 bake writes the `.clip` variants (`wgsl-prep.mjs` `clipDistancesVariant`, called by
   `wgsl-bake.mjs translate`): every vertex module whose entry point hands `passClipDist` to its
   fragment stage (objects, terrain, groundcover: 30 of the 42 vertex modules of the last bake)
   also gets `<hash>.vert.clip.wgsl` = the same naga output plus `enable clip_distances;`, an
   `@builtin(clip_distances) omw_clip_distances: array<f32, 1>` output member set to that
   distance, and a sidecar with the `clipdistances` directive. naga validates each variant like
   the base module. The change is purely additive (same bindings, locations and sidecar), so the
   fragment module and pipeline layout are shared; the fragment discard stays and is a no-op where
   the rasteriser already clipped. No variant when the distance is not an output (a fragment stage
   that does not discard by it) or when the extra slot would pass `maxInterStageShaderVariables`
   (16; the largest scene vertex stage uses 14 locations). The engine side was already in place:
   only a pass whose camera publishes `clipPlane` (the two water RTT cameras, not the root's
   neutral default) on a device created with `clip-distances` asks for the variant.
5. `naga` 30.0.1 validates `core/ripples_{blobber,simulate}.comp.wgsl`; the test runs it whenever
   the pinned tools are present.

**Remaining for WG8**: regenerate `wgsl/out` (`node wasm-build/webgpu/permutations.mjs`, then
`node wasm-build/webgpu/wgsl-bake.mjs`) and rebake with `OMW_WEBGPU=1`; then the acceptance walk
(Seyda Neen dock, an interior with water) side by side with WebGL2, checking the
`[gpu] water clip plane: clip-distances|discard` and `[gpu] ripples: compute` lines, and the
ripple compute modules in Chrome (read-only storage textures need Chrome 124+).

**The acceptance scenario: s1001-webgpu-water (2026-11-30, written, never run).** Run once per
renderer pass on one bake, s992's way (shared half `mp-scenarios/_webgpuab.mjs`, plan and verdicts
`wasm-build/webgpu-accept-sky.mjs` WATER_*, pinned by `server/test/webgpu-accept-sky.test.ts`, which reads
the spots back from Morrowind.esm when it is present):

```
SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
  HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s1001" LOG=<file> bash ci/jenkins/run-harness.sh
```

At noon in Clear, fixed cameras: the bay and the shore from the Seyda Neen start; knee-deep beside
the docks (the seabed 32 u under the water at -9856,-73216) facing the prison ship; the water round
the feet right after a few steps (the ripples); then Shunned Shipwreck, Cabin (an interior flooded
to 50, reached by PositionCell) across and down into the water. The WebGPU pass fails without a
`[gpu] water clip plane:` line, on one that does not follow the device's `[gpu] features: have=`
(clip-distances when the adapter has it, discard otherwise), without `[gpu] ripples: compute`, and
on s992's fault, drop and renderer checks. `harness-out/webgpu-water/index.html` is the sheet.

**First run (webgpu-b7c6786, Arc, both renderers, 2026-11-30):** the clip-plane and ripple
verdicts passed on WebGPU. The failures were the scenario's own (OT3-250):
- *Not a rendered scene*: ripples on WebGL2, and cabin and cabin-down on both renderers. These
  were real frames: one close water surface, and a dark interior over dark water (166-226
  colours, 18-42% one colour at 5 bits). They are now judged by the dim rule; a void still fails.
- *The bay*: WebGL2's bay was shot in rain, WebGPU's in sun. The forced Clear had queued behind
  the region's own transition to rain. The pass now waits for the drawn sky (`awaitSky`).

### WG9 (OT3-251) shadows

**Written (2026-11-16, unbaked):** `wasm-build/webgpu/wg_shadows.hpp` (pure, host-tested) and
`wg_shadows.cpp` (WebGPU objects). **Wired on the WG6 path (2026-11-24, unbaked and never run;
em++ syntax-checked):** the "shadows" block of `wgpu_scene.cpp`, one field set by the bridge.

1. **The five web stabilisation changes stay in `mwshadowtechnique.cpp` and run unchanged on
   WebGPU**: the cull (splits :1425, per-view latch :1243, world-up basis :1908, fixed-size pow2
   ortho :1999, texel-snapped crop :2762) is CPU work that does not depend on the API, and the
   WG6 path records whatever the shadow cameras cull. `wg_shadows.hpp` restates it line for line;
   the host test turns the camera through 360 degrees with a frustum box that crosses a pow2
   boundary and checks one texel size after warm-up, the square always on the texel grid, and that
   a reflection pass cannot inflate the main view's latch. `server/test/webgpu-logic.test.ts` pins
   the mirrored source lines on both sides. Nothing in it was touched by the wiring.
2. **Cascade passes** (`isCascadePass`): an RTT camera whose only attachment is a square,
   shadow-compared depth texture (`GL_DEPTH_COMPONENT24`, :561-567, :629) and no larger than 8192
   (the default `maxTextureDimension2D`; `?shadowres=16384` stays on the generic clamped RTT path).
   The bridge sets `TextureSource::shadowCompare` from `osg::Texture::getShadowComparison()` /
   `getShadowCompareFunc()`. Such a pass renders depth-only into `ShadowMap::layerViews[layer]` of
   a **depth32float 2D array** (`createShadowMap`); the cascade's `osg::Texture2D` never gets a
   texture of its own. Projection: standard Z and y flipped like every RTT, so the stored depth is
   GL's window depth and the rows are in GL order: `shadowSpaceMatrix` (GL texgen, built from the
   unremapped matrices) samples it unchanged. The caster pipeline is the generic one
   (`shadowcasting.*` through the WG5 bake, depth state and polygon offset from the caster state
   set; `casterDepthState` states the same). GL_DEPTH_CLAMP is not valid on WebGL2 (the OSG
   patch's `setModeValidity`), so WebGPU does not use `unclippedDepth` either.
   Casters between the sun and the view are kept by the cascade's near plane instead (OT3-2128,
   `webshadowfit.hpp` `casterNear`: two cells towards the sun).
3. **Which array, which layer** (`CascadeArrays`, host-tested): OSG draws a view's cascade cameras
   as consecutive pre-render stages before the view's pass, so consecutive cascade passes of one
   size share an array (up to 8 layers) and any other pass ends the run. Assignments stick across
   frames, so steady state creates nothing; a resolution change moves the cascade to a new array;
   the array goes with its last cascade (`forgetObject`). Grouping only decides layout: every
   texture gets a unique (array, layer) whatever the order. An array that must grow (first frames
   with more than one cascade) is recreated and the old one destroyed after that frame's submit
   (its commands still reference it); that frame's earlier cascades read zero (shadowed) once.
   The web default is ONE cascade (`play/index.html`), so in practice each view has a 1-layer array.
4. **Binding** (`planShadowBinding`, host-tested): what the WG5 sidecar declares decides. The bake
   turns each `sampler2DShadow shadowTextureN` into `texture g b unit 2d depth shadowTextureN` +
   `sampler g b unit comparison shadowTextureN` (wgsl-prep.mjs `SAMPLER_TYPES`, its
   `omw_shadow2DProj__shadowTexture0` specialisation and `textureProj` -> `texture(s, c.xyz / c.w)`
   rewrite). The unit is read from the `shadowTextureN` int uniform (`textureUnitFor`), which gives
   cascade N's `osg::Texture2D`; the bridge binds:

   | bound at the unit | `2d depth` | `2darray depth` | comparison sampler |
   |---|---|---|---|
   | a cascade with a slot | `layerViews[layer]` | `arrayView` | its compare (LEQUAL), linear, clamp (`createShadowSampler`) |
   | a cascade no pass drew yet, or nothing | 1x1 depth default | same | ALWAYS (lit) |
   | ShadowManager's fake map (1x1 `GL_DEPTH_COMPONENT32F`, ALWAYS: reflection, refraction at scale != 1, local map, character preview, sky) or MWShadowTechnique's RGBA fallback (ALWAYS) | 1x1 depth default | same | ALWAYS (lit) |

   Before this, the fake map's image fell through the colour upload (unsupported format) to the
   depth default read through a LEQUAL sampler: **every view with shadows disabled would have
   rendered fully shadowed**. A cascade under an `unfilterable` declaration gets its layer view;
   under a filterable-float one it is refused (default bound, `[gpu] shadow map ... not bindable`),
   never a validation error.
5. **Reversed-Z: NOT ADOPTED (decided 2026-11-24, reverses the 2026-11-16 paper decision).** Every
   WebGPU pass is standard Z, the canvas included (`sceneDepthConvention()`; `passConvention` follows
   it, so one line flips it). Reason: the WG5 modules are the WebGL sources with `@reverseZ 0`
   (their key is that source's hash), and those read clip depth as GL depth. `getLinearDepth`
   returns `gl_Position.z` itself (`lib/view/depth.glsl`): the `linearDepth` varying of terrain,
   groundcover, water and objects drives the fog (`applyFogAtDist`) and the **shadow fade**
   (`unshadowedLightRatio` against `maximumShadowMapDistance`). Remapped standard that z is
   `f(d - n)/(f - n)`, within one near distance of GL's; remapped reversed it is `n(f - d)/(f - n)`,
   about the near plane at every distance (the host test checks both): no fog and no shadow fade.
   `water.frag`'s `linearizeDepth(gl_FragCoord.z)` and the distortion compare against
   `opaqueDepthTex` assume GL window depth too. Adopting it needs a second, `@reverseZ 1` corpus
   with its own keys. The precision case for that day stays in the host test (near 1, far 2^17, at
   0.9 far: float32 separates ~710 units standard, ~0.12 reversed); standard Z on depth32float has
   the same 2^-24 step near 1 as WebGL2's 24-bit depth, so nothing is lost against WebGL2.

   **The decision as it stands (recorded 2026-11-28; the premise above was disproved by OT3-922):**
   the WebGPU renderer neither adopts nor refuses reversed-Z on its own: it **follows the engine
   per draw**. In Chrome the engine runs reverse-Z (WebGL2 has `EXT_clip_control`; depth.cpp logs
   "Using reverse-z depth buffer" and `@reverseZ` is 1 in the sources WG5 bakes), so the scene
   passes are reversed: ClipControl ZERO_TO_ONE projections left alone
   (`remapGlProjectionForClip`), AutoDepth's mirrored compares (`appliedDepthFunction`), the
   camera's clear value 0. Without clip control (standard-Z engine) they are standard. No pass
   gets a reverse the engine did not ask for (`PassConvention::reversedZ` stays off;
   `sceneDepthConvention()` describes only that bridge-imposed part). **Shadow maps stay standard
   Z on both renderers**: the caster state set forces ClipControl NEGATIVE_ONE_TO_ONE and a plain
   osg::Depth (mwshadowtechnique.cpp), the cascade camera clears to 1, and the comparison sampler
   uses the texture's LEQUAL. **Precision at max view distance:** WebGPU uses the engine's
   convention on the same format class as WebGL2 (reverse-Z: WebGL2 `GL_DEPTH32F_STENCIL8`,
   depth.cpp, against depth32float(-stencil8)), so the precision is WebGL2's: at 0.9 x far with
   near 1, far 2^17 the float32 step is ~0.12 units reversed (host test `reversedZ`), ~710 for a
   standard-Z engine. WG10 follows it: the MSAA depth resolve under post keeps the nearest sample
   under the engine's convention (`planPostScene` with `AutoDepth::isReversed()`, OT3-252
   2026-11-28; it used to be hard-wired to standard Z).
6. **Memory**, per shadowed view, WebGPU = WebGL2 by construction (4 bytes per texel both ways;
   WebGL2 `GL_DEPTH_COMPONENT24` is padded to 4 on every ANGLE backend): at the web's one cascade,
   **16 MiB at 2048 (low tier), 64 MiB at 4096 (mid), 256 MiB at 8192 (high)**; each extra cascade
   adds the same again. Shadowed views at run time: the main camera, plus water refraction when
   `refraction scale` is 1 (reflection, local map, preview and sky use the fake map). The array
   layout adds nothing (`shadowMemory` counts a hole only after a resolution change). The scene logs
   `[gpu] shadow map omw-shadow-array-N: RxR xL depth32float (B bytes)` per array and
   `[gpu] shadow maps: A arrays, C cascades, B bytes (WebGL2, same cascades: W bytes)` on change.
   **Found while measuring (OT3-920, fixed 2026-11-24, unbaked):** in the dual engine the GL
   calls still ran on the hidden WebGL2 canvas, and OSG's RTT setup allocated every cascade there
   too (`RenderStage` FBO + `Texture2D::apply`), so a WebGPU run held the shadow maps twice (high
   tier: 512 MiB). The hidden context now keeps a 1x1 cascade (section "OT3-920" above).

7. **Polygon offset (caster depth bias) parity, by analysis (2026-11-28).** The caster draws get
   `depthBias = lround(units)` and `depthBiasSlopeScale = factor` from the caster state set's
   PolygonOffset (`[Shadows] polygon offset factor/units`, defaults 1.1 / 4), not mirrored (the
   cascade pass is standard Z), with GL's `GL_POLYGON_OFFSET_FILL` override (scene_logic
   `derivePipelineState`, host-tested). The slope term is the same on both. The constant term
   differs in scale only: WebGL2's `GL_DEPTH_COMPONENT24` map (D24 unorm on most ANGLE backends)
   adds `units x 2^-24` everywhere; depth32float adds `units x 2^(exp(max z) - 23)` (WebGPU spec,
   "biased fragment depth"), which is the same `units x 2^-24` for primitives with light-space
   depth in [0.5, 1) and smaller below, by exactly the factor depth32float's own step is finer
   there. So the bias is the same `units` quantization steps on both renderers at every depth
   (what protects against self-shadowing from quantization), and only its absolute size shrinks
   near the light's near plane (less peter-panning there; PCF-footprint acne is the slope term's
   job and is unchanged). `depth24plus` would not buy exact parity: the spec lets it be a float
   format. Kept: depth32float. A bake still has to look for acne on surfaces close to the light
   (high terrain at noon) side by side with WebGL2.

**Left (needs a bake):** the first `OMW_WEBGPU=1` compile and run; shadows match WebGL2 and do not
shimmer on camera turn (s11/s172 screenshots side by side); the two log lines read the numbers
above; polygon offset parity (item 7: same bias in quantization steps; look for acne near the
light's near plane); and that the hidden GL context keeps a 1x1
cascade (OT3-920's log line).

**The acceptance scenario: s1002-webgpu-shadows (2026-11-30, written, never run).** Run once per
renderer pass on one bake, s992's way (shared half `mp-scenarios/_webgpuab.mjs`, plan and verdicts
`wasm-build/webgpu-accept-sky.mjs` SHADOW_*, the turn and its maths s993's `shadow-swim.mjs`; pinned
by `server/test/webgpu-accept-sky.test.ts`), on an idle box:

```
SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
  HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s1002" LOG=<file> bash ci/jenkins/run-harness.sh
```

High tier (8192 maps) in Clear: at noon the Seyda Neen ground with s993's shimmer leg (a still
control, a slow 60 degree yaw out and back with strip frames, the pose again), the street, the
hilltop in -1,-8 (acne close to the light's near plane); at 17h the same ground and street under a
low sun. The pass that ends second fails when WebGPU's turn-step swim, same-yaw maximum or return
to the pose is more than 0.01 of the ground mask above WebGL2's (the stabilisation holds or it
does not). The WebGPU pass fails without both memory lines, on an array that is not RxR x L x 4
bytes at the page's resolution, on WebGPU bytes above WebGL2's, and without `[gpu] hidden GL
quiet: on`. The speckle (acne's fine pattern) and the GPU process memory are reported, and
`harness-out/webgpu-shadows/index.html` is the side-by-side for the eye.

### WG10 (OT3-252) post-processing

**Written (2026-11-16, unbaked):** `wasm-build/webgpu/wg_post.hpp` (pure, host-tested) and
`wg_post.cpp` (WebGPU objects, syntax-checked against webgpu-headers only).

1. **Ping-pong** (`planPingPong`): restates `pingpongcanvas.cpp` (three FBOs, the `buffers` table,
   lastDraw/lastShader, the last technique's resolve pass to the canvas, render-target passes to
   their own target), pinned by `server/test/webgpu-logic.test.ts`. WebGPU forbids a pass sampling
   its own attachment; the host test runs ~2,300 chain shapes and finds no pass that does. The
   EMSCRIPTEN viewport fix (:319) is not needed on WebGPU: each pass is its own render pass and
   the viewport defaults to its attachment's size.
   A ping-pong texture is made when the plan first draws into it (`workMask`, `Scene::ensurePostWork`, OT3-3639): no
   shipped chain needs the third. The web's WebGL2 does the same (`workpictures.hpp`) and keeps one set of scene targets,
   not one for even and one for odd frames. `?lazywork=0` and `?oneset=0` go back, to measure.
2. **MSAA under post** (`planMsaa`): WebGL2 keeps single-sample under post (the plan reproduces
   it; the test pins the `effectiveSamples = 1` line). WebGPU: any `antialiasing` > 1 becomes 4x
   (WebGPU core has 1 and 4 only); colour and normals resolve in the scene pass through
   `resolveTarget`; depth resolves in `encodeDepthResolve` (a fullscreen pass reading
   `texture_depth_multisampled_2d`, writing `frag_depth`, keeping the nearest sample under the
   ENGINE's depth convention: max under reverse-Z, which is what the browser runs (OT3-922), min
   only for a standard-Z engine; `planPostScene`, 2026-11-28 below).
3. **Normals**: the plan can attach one (`MsaaPlan::normalsTarget`; the WebGL2 indexed-blend
   reason does not exist with per-target pipeline blend state), but nothing writes it yet: see
   "Normals: not available, and why" below.
4. **Gamma** (`postprocessor.cpp:512`): decided to keep the `adjustments` uGamma pass on WebGPU
   and NOT use an `-srgb` surface view: the GL path writes non-linear values to a non-sRGB
   framebuffer, so an sRGB view would change the look.

**Wired (2026-11-24, OT3-252), unbaked and never run.** Files: bridge
`osg/osg_wgpu_bridge.cpp` (`beginPostScene`, `recordPostCanvas`, `recordPostPass`, `PostInputs`),
`wgpu_scene.cpp` (`beginPostScenePass`, `resolvePostDepth`, `presentPostScene`, `postTexture`,
`modulesAvailable`), `wg_post.{hpp,cpp}` (`scenePassOps`, `sourceForUnit`, `clipFlipFor`,
`encodeBlit`), `wgsl-prep.mjs` (`clipFlip`). em++ `-fsyntax-only` against emdawnwebgpu (and OSG,
OpenMW, yaml-cpp, MyGUI headers for the bridge): `wgpu_scene.cpp`, `wg_post.cpp`, `osg_wgpu_bridge.cpp`.

- **Scene into the post targets.** The viewer's camera carries the PostProcessor as user data;
  its pass now opens on the scene's post targets (`createPostTargets` at
  `PostProcessor::renderWidth/Height`, Tex_Scene's format: rgba8 or rgba16f) instead of the
  canvas, as GL renders into FBO_Primary whether post is on or off. It is a texture pass: rows in
  GL order, and its depth is the **engine's own** per draw (OT3-922: in the browser reverse-Z,
  cleared to the camera's 0, AutoDepth's GEQUAL; the 2026-11-24 text said "standard Z", which was
  WG9's wrong premise). A compute dispatch inside the camera reopens it with loads (the
  multisampled colour is stored, not discarded, so the segment continues; colour resolves at the
  end of every segment).
- **MSAA depth resolve follows the engine (fixed 2026-11-28, unbaked).** `ensurePostTargets` used
  to call `planMsaa(..., /*reversedZ*/ false)`, so under the browser's reverse-Z the resolve kept
  the MINIMUM sample, i.e. the farthest: every silhouette pixel handed omwfx the sky's cleared 0
  (bloomlinear's `is_sky` test, debug's depth view). `PostSceneConfig::reversedZ` now carries
  `SceneUtil::AutoDepth::isReversed()` (set in the bridge's `postSceneConfig`; a change recreates
  the targets) and `wg_post.hpp planPostScene` picks max under it. Host test `wg_post_test`
  `postDepthFollowsEngine` (an edge pixel of wall and sky, with `resolveNearest`, the CPU twin of
  the resolve shader), wiring in `server/test/webgpu-logic.test.ts`; both fail on d965a8a1.
- **The chain** (`recordPostCanvas`, in place of `PingPongCanvas::drawImplementation`): the
  masked filter (`filterTechniques`), the dirty render targets sized from the scene size and
  cleared to their clear colour, then `planPingPong`; each pass applies its technique's root
  stateset and its own stateset as GL does, and draws the canvas triangle (as `osg_Vertex` and as
  attribute 0, `_omw_Vertex`) with the WG5 module of its program into a ping-pong target, its own
  render target, or the canvas. Inputs (`sourceForUnit`): last shader / last pass from the plan,
  depth = the scene depth (desktop GL binds the opaque depth copied before the transparent bin;
  since OT3-962 WebGL2 binds Tex_Depth, the same whole-scene depth, so bloomlinear's sky test and
  debug's depth view agree between the renderers. Before it WebGL2 read a never-written,
  LINEAR-filtered (so incomplete) depth texture: "far" everywhere), normals = a neutral (0, 0, 0, 1)
  1x1, distortion = this frame's Tex_Distortion when the bridge recorded the distortion bin into it
  this frame (OT3-963, below), else the same neutral (no offset: `internal_distortion` stays an
  identity, what the cleared target holds), eye adaptation = white, technique
  units = what OSG applied. `omw_wgFlipY` = 1 into a texture, 0 into the canvas (WG5 table).
- **Copy only** (`encodeBlit`, hand-written WGSL, linear upscale like `fullscreen_tri`): post off,
  every technique masked, or **any pass's module missing** (checked for the whole chain first, so
  a hash mismatch between the re-assembled omwfx corpus and the engine's real source shows the
  plain scene and logs `[gpu] post: an omwfx pass has no WGSL module` instead of a black frame).
- **MSAA + post** on WebGPU: the bridge reads `[Video] antialiasing` every frame (`planMsaa`: 0/1 ->
  1, else 4); a change recreates the targets, pipelines are keyed on the sample count, and
  `alphaToCoverage` is dropped at one sample (`alphaToCoverageAllowed`: WebGPU rejects it there).
  WebGL2 keeps its rule. On the web the same dropdown still drives SSAA through the page
  (`renderingmanager.cpp`, `__omwSetSSAA`), so on WebGPU both apply; dropping SSAA under WebGPU
  is a page/engine follow-up.
- **Live HUD toggles**: the chain is re-read from `PingPongCanvas::getPasses()` every frame and
  modules are looked up per `osg::Shader` (cached, forgotten on deletion), so a toggled technique
  draws on the next frame without a reload; its first use creates its pipelines (counted by
  `PipelineStats` as after warm-up, once).
- **Normals: not available, and why.** The scene side can attach a normals target
  (`MsaaPlan::normalsTarget`, `sceneAttachments`), but nothing would write it: on the web
  `PostProcessor` nulls `glDisablei`, so `mNormalsSupported`/`mNormals` stay false, every scene
  shader is compiled (and baked by WG5) with `disableNormals=1`, and a WebGPU colour target with
  no shader output must have writeMask 0. Enabling it needs an `OMW_WEBGPU` runtime branch in
  postprocessor.cpp, a second WG5 corpus of the scene permutations with `disableNormals=0`, and
  2-target pipelines for every scene draw. `debug.omwfx`'s normals view reads the neutral texture.
- **Not on WebGPU yet**: mipmapped omwfx render targets keep one level (no shipped technique asks);
  the HDR luminance (`LuminanceCalculator`, eye adaptation) is not recorded. OT3-1110 does not need it: its eye
  adaptation is plain omwfx (`shaders/eyeadapt.omwfx`, 16x16 and 1x1 render targets kept across
  frames, recorded like bloomlinear's), and its float scene (`[Post Processing] web float scene`)
  reaches WebGPU through Tex_Scene's format: `GL_RGBA16F` -> `rgba16float` post targets
  (`ensurePostTargets`) and scene pipelines in that format (`beginPostScenePass`).
- **The distortion bin (OT3-963, 2026-11-28, unbaked).** GL's `DistortionCallback`
  (`mwrender/distortion.cpp`) draws render bin 14 ("Distortion", `DISTORTION=1`: geometry with the NIF
  extra data shader "distortion", mod content only; vanilla Morrowind has none) by switching the scene
  stage from FBO_Primary to FBO_Distortion (Tex_Distortion, scene size x `DistortionRatio`), clearing it
  to (0, 0, 0, 1), drawing the bin and switching back. Those switches are raw GL the recording never
  saw, so on WebGPU the bin drew into the scene pass (its offset colours visible) and the chain read
  the neutral texture. Now, under `OMW_WEBGPU`, the callback hands the bin to the bridge
  (`MWRender::WebGpu::drawDistortionBin`): `Recorder::recordDistortionBin` opens the scene camera's pass
  first if it is not (its clears come first, as on GL), then `Scene::beginInnerPass` ends it and opens
  a pass on this frame's Tex_Distortion cleared to (0, 0, 0, 1); the bin's leaves record there (their
  RecorderCallback sees the same camera with a pass open) and `Scene::endInnerPass` reopens the camera's
  pass with load ops, on the post targets (`scene_logic planInnerResume`; the camera's WG12 reads are
  kept for its real end). The chain binds that texture at `kUnitDistortion` only for the frame and the
  texture it was drawn into (`InnerTargetMark`; `wg_post sourceForUnit`'s `distortion` flag,
  `UnitSource::Distortion`). An empty bin (every vanilla frame) splits nothing: no extra pass, and the
  neutral texture is what the cleared target would hold. The bin is never drawn into the scene pass.
  The distortion shader's occlusion compare reads `opaqueDepthTex`, written since OT3-984 (below).
  Host tests: scene_logic_test (planDistortionPass,
  planInnerResume, InnerTargetMark), wg_post_test (the distortion unit); source guards
  `server/test/webgpu-distortion.test.ts`. Needs an `OMW_WEBGPU=1` bake.
  **Acceptance: s1020** (`wasm-build/mp-scenarios/s1020-distortion-bin.mjs`, 2026-11-30, never run),
  per renderer pass (`HARNESS_RENDERER=both`). Its fixture (`_distort.mjs`) is a single-player mod
  built at run time from scratch: a 4.0.0.2 NIF whose root carries `omw:data`
  `{"shader":{"distortion":{"strength":1}}}`, a billboard square with a pure white texture (rg = +1,
  the scene shifted by 0.14 of the screen right and up), placed 60 u ahead of the camera by its
  Lua (a Static record from `world.createRecord`). The verdict compares the same view without the
  mesh, with it and without again: the view behind the square must be the scene shifted by that
  offset (a flat fill, the bug's signature, and a flipped axis are named), the rest unchanged.
  The bin's draws need the `DISTORTION 1` variant of their material in the bake: permutations.mjs
  `DISTORTION_MATERIALS` (diffuse, the fixture's; alpha-tested, alpha-blended, additive) adds three
  objects.frag modules (diffuse and alpha-blended share one) to the host corpus (130 sources, all
  translate), so wgsl/out must be regenerated before the bake.
- **The opaque depth (OT3-984, 2026-11-28, unbaked).** GL's `TransparentDepthBinCallback`
  (`mwrender/transparentpass.cpp`) blits the scene depth into FBO_OpaqueDepth (this frame's
  Tex_OpaqueDepth) after the opaque bins and before the transparent bin draws; soft particles (the
  `opaqueDepthTex` uniform `shadervisitor.cpp` puts on their stateset) and the distortion bin (the
  uniform on the bin's stateset) sample that copy, since they cannot read the depth they draw into.
  WebGL2 does so since OT3-962. On WebGPU the blit is raw GL the recording never sees, so
  Tex_OpaqueDepth was a zero-filled render target, the far plane under the engine's reverse-Z: soft
  particles never faded into geometry and the distortion mask never occluded. Now, under
  `OMW_WEBGPU`, the callback hands the bin to the bridge (`MWRender::WebGpu::copyOpaqueDepth`, after
  its scene-FBO check, before the blit; false on WebGL2): `Recorder::copyOpaqueDepth` scans the bin
  for a draw that samples the copy (a leaf whose StateGraph path carries the uniform, each node asked
  once: `scene_logic AncestorFlagScan`) and the stage for a later bin whose own stateset carries it
  with draws (the distortion bin). Only then `Scene::copyOpaqueDepth` (`scene_logic
  planOpaqueDepthCopy`: only from the scene pass on the post targets, never inside an inner pass)
  ends the scene pass, writes its depth so far into `post.opaqueDepth` (`wg_post encodeOpaqueDepth`,
  a depth32float created on first use: `copyTextureToTexture` of the single-sample scene depth, both
  depth32float and the whole subresource as WebGPU requires; under MSAA the depth-resolve pass from
  `depthMs`, the nearest sample under the engine's convention, since a copy needs equal sample counts;
  `opaqueDepthWrite`) and reopens the scene pass with load ops. A draw that binds this frame's
  Tex_OpaqueDepth binds that copy from then on (`StateInputs::texture`, `scene_logic opaqueDepthFor`:
  the frame and the double-buffered texture the copy was made for; reset at each scene frame). The
  distortion bin copies before its own pass when no transparent bin did this frame. The values are
  the engine's window depth, as GL's blit: the scene pass keeps the engine's convention per draw.
  **Cost:** nothing in a frame where nothing samples it (no split, no copy, no texture until first
  use; the scan asks each StateGraph node of the transparent bin once); otherwise one depth copy (or
  one fullscreen resolve pass under MSAA) and one reopen of the scene pass with loads, i.e. one more
  `passes=`, counted as `opaqueDepth=` (copies per frame) on the `[gpu] perf` line and
  `__omwWgpuPerf.opaqueDepth`; 4 bytes a pixel of memory once created. Logs: `[gpu] opaque depth WxH
  (copy|msaa resolve)` when created, `[gpu] opaque depth written before the transparent bin` once.
  Host tests: scene_logic_test (planOpaqueDepthCopy, opaqueDepthFor, AncestorFlagScan), wg_post_test
  (opaqueDepthWrite, the resolve direction), wg_perf_test (the counter); source guards
  `server/test/webgpu-opaque-depth.test.ts`. Needs an `OMW_WEBGPU=1` bake (engine C++ in
  transparentpass.cpp, OMW_WEBGPU-only); acceptance: s989-style smoke/steam against geometry
  side by side with WebGL2.

**Acceptance of OT3-962: s1012-webgpu-depth (2026-11-30, written, never run).** One retail client per
renderer on one engine (s1010's way: `_abrun.mjs`, the chain toggled through `pp:`), Seyda Neen at
noon in Clear: at the horizon (`VIEWS.inland`) the debug depth view (`omw_GetLinearDepth / far`, the
function bloomlinear's `is_sky` reads), bloomlinear + adjustments and adjustments; at the chimney
(`VIEWS.chimney`: up at Morrowind.esm's `active_chimney_smoke02` over the roof east of the street) the
smoke under the default chain and the depth view. Each depth view must separate sky from geometry
(`depthViewProblems`: some far pixels, not nearly all of them -- the pre-OT3-962 WebGL2 picture --
and the ground near the camera not far) and the two renderers must agree on the sky's share within
5 % (`skyAgree`); every pair within s989's provisional thresholds; on WebGL2 `transparentpass.cpp`'s
`Opaque depth copy: WebGL2 depth blit WxH ok` and no `raised 0x`; on WebGPU no validation error, not
recorded or device lost. The bloom's lift of the sky and ground bands is reported. Contact sheet
`harness-out/s1012/index.html`.

First run, webgpu-b7c6786 (2026-11-30): WebGL2 passed its own checks (the depth view 10.1 % far at
the horizon, 26.9 % at the chimney; the copy line). Every WebGPU failure ("only 0 % of the depth view
reads far", the sky shares 10.1 vs 0 %, the depth pairs at ssim 0.37-0.42) was one cause: the debug
technique had no WGSL module, so the chain fell back to a copy and the "depth view" was the plain
scene (fixed in the bake, OT3-252 above). Nothing in that run says the WebGPU depth itself is wrong.
s1012 now also judges the WebGPU post lines (`postProblems`: a copy fallback fails as one) and the
bloom on each renderer (`bloomSkyLift`: bloomlinear did not light the sky on WebGPU there, OT3-252's
render-target clone).

```
SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
  HARNESS_RENDERER=webgpu HARNESS_GPU=intel SCENARIOS="s1012" LOG=<file> bash ci/jenkins/run-harness.sh
```

**Acceptance of OT3-984: s1013-webgpu-soft (2026-11-30, written, never run; the scenario half).**
One retail client per renderer per boot on one engine (`_abrun.mjs`), first person at a fixed pose
read back (`webgpu-accept.mjs` `SOFT_PLAN`): `smoke` (Seyda Neen at noon in Clear, up at the chimney
smoke over the roof, `VIEWS.chimney`), `smoke-msaa` (the same with `?aa=4`: the resolve path) and
`fire` (Eldafire's House, the hearth fire from the open floor, `FIRE_VIEW`); `S1013_BOOTS` picks.
Each shot is paired (s989's provisional thresholds; smoke and flames move between the runs). On
WebGPU (`opaqueDepthProblems`): `[gpu] opaque depth WxH (copy)` -- `(msaa resolve)` on smoke-msaa --,
`[gpu] opaque depth written before the transparent bin`, no refused write, and
`__omwWgpuPerf.opaqueDepth` above 0 at the view (copies per frame over the engine's 5 s window);
smoke-msaa's post targets at `samples=4`; no validation error, not recorded or device lost. On WebGL2
the OT3-962 copy line. The fade itself is judged by eye on `harness-out/s1013/index.html`.

```
SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
  HARNESS_RENDERER=webgpu HARNESS_GPU=intel SCENARIOS="s1013" LOG=<file> bash ci/jenkins/run-harness.sh
```

**Left (needs a bake):** rerun `permutations.mjs` + `wgsl-bake.mjs` (the omwfx vertex modules
change: `omw_wgFlipY`; OT3-921 changes every module), then verify that the engine's omwfx sources
hash to the baked ones (else the copy fallback runs: `__omwWgslMisses` has the sources to bake),
the four techniques match WebGL2 side by side, MSAA + post together, and a HUD toggle without
reload.

**Acceptance: s1010-webgpu-post (OT3-252, 2026-11-30, written, never run).** One harness run,
both renderers on one `OMW_WEBGPU=1 TEST_HOOKS=1` engine, one retail client at a time (WebGL2,
then WebGPU: launchClient `opts.renderer`, s989's way), Seyda Neen at noon in Clear on a frozen
clock, first person, two fixed views read back from the pose mirror (`wasm-build/webgpu-accept.mjs`
`VIEWS` inland and street; the browser half is `mp-scenarios/_abrun.mjs`). Boot `live` is the
default page (chain `adjustments`); at each view the chain is **toggled live**, no reload:
adjustments, bloomlinear + adjustments, debug (the depth view), none (internal_distortion alone),
adjustments again. The toggles go through `pp:` (client Lua `scripts/mp/pptoggle.lua`, a test
hook): openmw.postprocessing `Shader:enable/disable`, which queue `PostProcessor::enableTechnique`
/ `disableTechnique`, the calls the HUD's buttons make (the HUD window itself is not clicked); the
chain is read back (`pp:chain`, `ppChain`) before each shot. Boot `msaa` is `?aa=4&ppchain=
bloomlinear,adjustments`. Fails on: the boot chain not the URL's; per renderer a toggle that left
the picture unchanged or a return to adjustments that is not the first picture; a pair outside ssim
>= 0.80 / <= 10 % differ (provisional, s989's); on WebGPU no `[gpu] post: the scene renders into the
post targets`, post targets not `samples=1` (live) / `samples=4` (msaa), any `[gpu] post: an omwfx
pass has no WGSL module` (the copy fallback), any validation error / not recorded / device lost.
Contact sheet `harness-out/s1010/index.html`. Pinned by `server/test/webgpu-accept.test.ts` and the
Lua runner (OT3-252 section).

```
# after an OMW_WEBGPU=1 TEST_HOOKS=1 engine bake (morrowind:webgpu-<tag>) and the tier2 peer:
SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
  HARNESS_RENDERER=webgpu HARNESS_GPU=intel SCENARIOS="s1010" LOG=<file> bash ci/jenkins/run-harness.sh
```

**First run, webgpu-b7c6786 (2026-11-30, Arc, `HARNESS_RENDERER=both`): s1010 and s1012 FAIL; two
WebGPU bugs and two wrong checks, fixed unbaked.**
- **The debug technique had no WGSL module** (`[gpu] wgsl miss: main c63a1583ea230662`, then the
  copy fallback: WebGPU's "debug" and "depth" shots were the plain scene, so s1012's WebGPU depth
  view read 0 % far and every debug pair was ssim 0.37-0.42). `permutations.mjs` set `OMW_NORMALS`
  from the technique's `pass_normals` (debug.omwfx asks for it); the engine compiles with
  `Technique::getNormals()` = `pass_normals && mSupportsNormals`, and the web PostProcessor never
  supports normals (it nulls `glDisablei` under `__EMSCRIPTEN__`). The bake now reads that rule from
  postprocessor.cpp (`webSupportsNormalsRT`): every omwfx pass is `OMW_NORMALS 0`, and all 11 omwfx
  sources of the WebGL2 capture of that run hash to the host corpus (the debug pass translates: glslang
  + naga, 2/2). Needs the WGSL regen (`permutations.mjs`, `wgsl-bake.mjs`) before the bake.
- **bloomlinear added nothing on WebGPU** (not a listed failure: the bloom pairs were within the
  thresholds; the sky band's median rose 4.9-6.7 on WebGL2 and 0 on WebGPU). The bridge's
  `recordPostPass` drew a render-target pass into `SubPass::mRenderTexture`, which is a clone: the
  canvas's passes are copies of PostProcessor's template, and the `SubPass` copy constructor makes a
  new `Texture2D` while the FBO (its attachment) and the statesets (the rt1..rt3 samplers) stay
  shallow. The next passes sampled the untouched originals. It now draws into the FBO's colour
  attachment (`postRenderTarget`). s1010 (inland) and s1012 now judge the lift (`bloomSkyLift`:
  the sky band's median luminance up by >= 1.5; cloud drift between two shots moved it 1.4 at most).
- **s1010's WebGL2 debug shots "not a rendered scene"**: a depth view is a grey ramp (176 colours,
  37-62 % in one bucket). The debug step is a `depthView` now, judged by s1012's
  `depthViewProblems`.
- **"back on adjustments, the picture is not the first one" (ssim 0.96, both renderers, inland)**:
  the world moved between the two shots (an NPC walked through, the clouds drifted, the haze
  settled; 0.05-0.25 % of the pixels). `toggleSame` judges the picture's tone instead: the median
  luminance shift (`image-diff.mjs` `lumShift`) within 4 (a correct return measured 0-2.4,
  adjustments off 11.9-14.2), <= 2 % of the pixels changed, and ssim >= 0.90 against a gross failure.

### WG11 (OT3-253) GUI and maps

**Written (2026-11-16, unbaked):** `wasm-build/webgpu/wg_gui.hpp` (pure, host-tested) and
`wg_gui.cpp` (WebGPU objects, syntax-checked against webgpu-headers only).

1. **MyGUI** (`components/myguiplatform`): `GuiRing` is one vertex buffer per frame,
   sub-allocated per batch with `queue.writeBuffer` (1 MiB to start). It is replaced only at a
   frame boundary after a frame overflowed (the overflowing batch is skipped for that one frame),
   to the next power of two above the demand; after warm-up (120 frames) any replacement logs
   `[gpu] gui ring buffer grown after warm-up`. The host test runs 1,000 steady frames with one
   creation. The pipeline takes the WG5 module of `gui.vert/frag`, the `MyGUI::Vertex` layout
   (24 bytes: float32x3 @0, unorm8x4 @12, float32x2 @16, pinned against the GL attribute
   pointers), SRC_ALPHA/ONE_MINUS_SRC_ALPHA, triangle list, no depth. **No scissor path is
   needed**: the platform has no glScissor (MyGUI clips on the CPU; pinned); `setGlScissor` exists
   for anything else.
2. **Local map fog** (`localmap.cpp`, 32x32 RGBA): `uploadFog` with `writeTexture`, tight
   128-byte rows (writeTexture has no 256-byte row rule).
3. **Global map overlay** (`globalmap.cpp`): per-cell viewports into the overlay RTT go through
   `glRectToWebGpu`, which flips y only on the canvas; RTTs keep GL row order
   (`wg_conventions.hpp`), so the cell lands on the same texels as on GL. Its `cpuCopy` (an
   osg::Image attached to the overlay camera) is a readback and must use WG12's async path.

**Wired on the WG6 path (2026-11-23, unbaked and never run).**

- **One `openmw/` hook, compiled only with `-DOMW_WEBGPU`.** `configure-openmw.sh` adds the define
  to `CMAKE_CXX_FLAGS` only when `OMW_WEBGPU=1` (the Dockerfile's ARG reaches it); unset, the
  flags string is exactly what it was (`server/test/webgpu-build.test.ts` expands it). The hook is
  one `#ifdef OMW_WEBGPU` block at the **end** of `myguirendermanager.cpp`, so nothing above it
  moves: MyGUI's log/exception macros embed `__LINE__`, and the default file preprocesses
  byte-identical to before (checked with `em++ -E` against HEAD). `Drawable::drawImplementation`,
  the WebGL2 draw, is untouched. Cost: the opt-in bake compiles components/openmw-lib with a
  different flag set (no ccache reuse with the default bake).
- **MyGUI**: the bridge calls `MyGUIPlatform::WebGpu::draw()` (the hook, which reaches the private
  batch vectors by explicit instantiation, as the bridge does for RigGeometry) for the GUI drawable
  instead of its GL draw. It applies the same OSG state batch for batch (GUI state set, injected
  state set, the batch texture or the dummy on unit 0) and hands each batch's `MyGUI::Vertex` bytes
  to the bridge's `recordGuiBatch`, which splits them (`gui::splitVertices`, bounded by
  `gui::batchVertexCount`) into position/colour/texcoord0 streams and records one **dynamic** scene
  draw: the scene's per-frame vertex ring (no buffer per batch or frame), its pipeline cache, the
  blend state OSG applied, the texture bound by reflection. The GUI camera has no attachments, so
  its pass is the canvas, loaded (clear mask NONE). The `wg_gui.cpp` standalone ring/pipeline
  (`GuiRing`, `createGuiPipeline`, `drawBatch`) is superseded by the scene path and unused.
- **gui.vert/gui.frag WGSL**: the WG5 module of the captured source wins (`<hash>.vert.wgsl`);
  until the corpus has it, the hand templates `wgsl/templates/compatibility/gui.{vert,frag}.wgsl`
  (+ `.reflect`) are the fallback (validated with naga 30.0.1; the sidecars are host-tested
  against the WGSL). GL clip z maps to `[0, 1]`; the texture matrix is identity (the GLES rewrite).
- **Fog of war / any CPU-updated image**: `textureFor` rewrites a dirtied image in place
  (`gui::textureUpdate`: same dim/format/size/layers/mips, not a render target) with
  `writeTexture` into the existing texture: no texture creation and no bind-group flush per frame
  while exploring (before, every `dirty()` released the texture and dropped **all** bind groups).
- **Global map overlay**: each cell camera's viewport goes through `gui::glRectToWebGpu` in
  `Scene::beginPass` (clamped inside the attachment). The overlay texture is an RTT target of the
  scene; the quads sample the local-map RTTs.
- **Local map**: OpenMW's own `projectionMatrix` uniform (vertex.glsl's clip transform, set by the
  local-map camera, character preview, sky, precipitation occlusion) is remapped per pass like
  `osg_ProjectionMatrix`; before, an RTT camera that sets it drew upside down with GL depth.

The global map's `cpuCopy` (the image attached to an overlay camera, copied into `mOverlayImage`
by `copyResult`, used for saving the explored overlay) is read back from WebGPU since OT3-254
(2026-11-27, WG12 "Render-texture reads" below); before it, OSG's FBO read on the quiet hidden GL
context left the image junk and a saved game's overlay lost this session's exploration.

**Fixed (OT3-959, 2026-11-28):** the 1x1 dummy texture of a texture-less batch is an image-less
GL_RGB texture; the scene allocated it as a zeroed rgba8 target that sampled (0,0,0,0) where
WebGL2's samples (0,0,0,1), so such a batch was transparent instead of black. It is now created
opaque black, with every other RGB-family target (WG6 "Formats without alpha"). Input on the WebGPU
canvas: fixed (OT3-253, 2026-11-27, WG4 "Input and resizes"). Then on the first
`OMW_WEBGPU=1` bake: the five files above compile in the bake (they were only syntax-checked);
`[gpu] MyGUI batches recorded through the scene` appears; menus, chargen, inventory, dialogue,
journal, spellmaking and both maps match WebGL2; no `vertex ring grown` and no
`pipelines created after warm-up` after the menus.

**Acceptance: s1011-webgpu-gui (OT3-253, 2026-11-30, written, never run).** One harness run, one
retail client per renderer on one `OMW_WEBGPU=1 TEST_HOOKS=1` engine (s989's way), in Arrille's
Tradehouse (an interior: nothing behind the windows differs by sky, weather or clock), first person,
one fixed pose read back (`webgpu-accept.mjs` `GUI_POSE`). The tour (`GUI_STEPS`): `ui:Interface`
(inventory, map, magic, stats), `ui:Journal`, `ui:ChargenRace` (the preview RTT), `ui:ChargenClassPick`,
`ui:ChargenBirth`, `svc:open:SpellCreation:arrille`, `uimode:map` (the local map and its fog), then a
**real click** on the map window's World button (`worldButtonPoints`: its centre from
`openmw_map_window.layout` and the `[Windows] map` defaults at the `guiScale` mirror, then points
around it, until the map window's box changes) for the world map and its overlay, a real Escape for
the main menu and a **real click** down its button column from above until it closes (Return is the
top button), and the dialogue with Arrille (the quest bot's Activate, Goodbye). Each window is shot
and paired (ssim >= 0.80, <= 10 % differ, provisional). Then the tour runs **a second time**: on
WebGPU the `[gpu]` lines printed during it must hold no `vertex ring grown`, no `vertex ring full:
chained`, no `gui ring buffer grown after warm-up` and no `pipelines created after warm-up`
(`guiBufferProblems`; the first tour's lines are logged, not judged); `[gpu] MyGUI batches recorded
through the scene` must appear, and no validation error, not-recorded or device-lost line. Contact
sheet `harness-out/s1011/index.html`; pinned by `server/test/webgpu-accept.test.ts`.

**First run (webgpu-b7c6786, Arc, `HARNESS_RENDERER=both`, 1 lane, no retry): FAIL, the same way on
both renderers, every failure the scenario's own** (OT3-253, fixed in its commit; `server/test/webgpu-accept-gui.test.ts`).
Every pair that was shot matched (inventory 0.97, journal 1.00, spellmaking 0.99, local map 0.98,
world map 0.97, main menu 0.98), the World button and the main menu took real clicks on both, and the
second tour's WebGPU lines held no late buffer or pipeline.
- *Chargen "never came up"* (both tours, both renderers): the `?start=` deep-link sets the QA
  auto-chargen (`index.html` `OPENMW_QA_AUTOCHARGEN`), and `CharacterCreation::onFrame` answered each
  window the frame it opened, applying its defaults (the second tour's stats window shows the class
  and the sign it gave). The page now leaves it out for `&autochargen=0` (`GUI_BOOT_QUERY`), and a
  chargen mode taken off the stack from outside its own buttons (Lua `removeMode`/`setMode`, Escape)
  removes its window unapplied once creation is over (`WindowManager::closeChargenWindowOf`,
  chargenstate -1; before, the modal window stayed up with the stack at "none"). Engine rebake.
- *First inventory "not a rendered scene"* (317 colours, 55 % one colour, lum 26): a real dim frame,
  dark panels over a dark interior and an unexplored black local map (40 % at 5 bits). The whole tour
  is judged by the dim rule (`guiSceneProblem`); black, flat and white frames still fail.
- *WebGL2 second-tour main menu missed*: the first tour's hit (fy 0.40, the top edge of Return) was
  the only point tried. A remembered click is now tried first, then the whole scan (`retryFirst`).
- *The second tour's maps were swapped*: the map window keeps the world map. The World button is
  clicked again after the world shot and the local map must come back (`mapBack`).
- *Dialogue pair ssim 0.77*: the same window over two framings of Arrille (the walk up ends anywhere).
  It is paired on the dialogue window alone (`pairBox`, `[Windows] dialogue`): 0.97 on those shots.

```
SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
  HARNESS_RENDERER=webgpu HARNESS_GPU=intel SCENARIOS="s1011" LOG=<file> bash ci/jenkins/run-harness.sh
```

### WG12 (OT3-254) readback

**Written (2026-11-16, unbaked):** `wasm-build/webgpu/wg_readback.hpp` (pure, host-tested) and
`wg_readback.cpp` (WebGPU, syntax-checked against webgpu-headers only).

1. **One async helper**: `request(rect, surface, channels, cb)` queues a read; the copy is encoded
   with `copyTextureToBuffer` (bytesPerRow aligned to 256) from the frame hook for the canvas
   (the surface has `CopySrc` since WG4) or from `encodeAt()` where the WG6 recording reaches the
   point a GL reader ran; after submit `mapAsync` (AllowSpontaneous, no ASYNCIFY/JSPI); the
   callback gets RGB(A) bytes a frame or more later. Two MapRead buffers, reused (a buffer is
   replaced only when a request outgrows it).
2. **Layout**: `unpack` drops the padding, swizzles BGRA, forces alpha 255 on the opaque canvas
   and emits rows in GL order, i.e. the exact bytes `screenshotmanager.cpp`'s WebGL2 path gives
   the writers (glReadPixels RGBA bottom-up, alpha dropped into GL_RGB). The host test builds a
   random BGRA canvas, simulates the padded copy for odd-sized rects and compares byte for byte
   with a model of the WebGL2 path.
3. **Synchronous callers, wired (2026-11-23)**: every engine reader is a `glReadPixels` call
   (`osg::Image::readPixels`): F12 is `osgViewer::ScreenCaptureHandler` (READ_PIXELS at END_FRAME,
   GL_RGB since `engine.cpp` sets `traits->alpha = 0`), the save thumbnail is
   `screenshotmanager.cpp`'s `ReadImageFromFramebufferCallback` (GL_RGBA at the HUD camera's bin
   100). Both are synchronous and cannot wait for `mapAsync` (the callback runs in a later browser
   task: a wait deadlocks). So the WebGPU bake **defines `glReadPixels`**
   (`wasm-build/webgpu/wg_readpixels.cpp`): emscripten renames its GL entry points to
   `emscripten_glX` and aliases `glX` only when native code does not define it (libwebgl.js
   `recordGLProcAddressGet`), so every caller, OSG's static GL table included, reaches it.
   - No WebGPU device (the page chose WebGL2, or the device is not up): the same call goes to
     `emscripten_glReadPixels`. The WebGL2 path of the dual engine reads exactly what it did.
   - WebGPU running, a canvas read (read FBO 0, no pack buffer, RGB/RGBA unsigned byte, no
     `GL_PACK_SKIP_*`): answered from `latestGrab()` with `serveFromGrab` (GL row order, honours
     `GL_PACK_ALIGNMENT`/`GL_PACK_ROW_LENGTH`, alpha 255, padding untouched; the host test compares
     it byte for byte with the WebGL2 model for odd rects in both formats), then a fresh grab is
     asked for. Anything else (an FBO read, a worker thread) goes to GL and logs once
     `[gpu] readback: glReadPixels left to GL: <why>`.
   - **Warm grabs**: `omw_webgpu_start()` calls `readback::armWarmGrabs()`; the frame hook asks for a
     whole-canvas RGB grab every `kWarmEveryFrames` (120, about 2 s at 60 fps), so a sync read is
     served a picture at most that old (**a frame or more late, never a stall**). Cost: one canvas
     copy + map + unpack every 2 s on WebGPU only; WG15 should measure it. With no grab yet
     (`kServeMaxAgeFrames` 600) the read is answered black and logs
     `[gpu] readback: no canvas grab yet ...`.
   - The thumbnail's reader is a draw callback on an empty drawable, which the WG6 bridge would
     record instead of calling: `RecorderCallback` now runs a `ReadImageFromFramebufferCallback`
     (matched by type name; the class lives in screenshotmanager.cpp) so its `readPixels` happens.
   - `screencapture.cpp:136` (the browser download) reads the PNG file F12 wrote, not the GPU: it
     needs nothing. **openmw/ is not edited** (a test pins that screenshotmanager.cpp and
     screencapture.cpp carry no WebGPU branch), so the default engine stays byte-identical.
   - **Pre-GUI grabs (OT3-254, 2026-11-27).** WG11 draws the GUI on the same canvas, so a
     whole-canvas grab has the save menu in it, where WebGL2 reads the thumbnail at the HUD camera's
     bin 100, before the GUI camera. A second warm grab is taken at the **pre-GUI point**: the first
     MyGUI batch of a frame (bridge `recordGuiBatch` -> `Scene::preGuiPoint`, which ends the GUI
     pass only when such a copy is queued, copies the canvas and reopens the pass with loads); a
     frame that draws no GUI serves it at its end (the canvas then is the pre-GUI picture). The
     bridge runs the thumbnail's reader between `readback::begin/endThumbnailRead`, and
     `glReadPixels` answers it from the pre-GUI grab (`pickGrab`: F12 keeps the presented canvas,
     GUI included, as on WebGL2; each falls back to the other kind rather than black). Cost: a
     second canvas copy + map every `kWarmEveryFrames` on WebGPU only. Requests now carry a
     `Stage` and a target and are taken by `servedAt` (host-tested), not strictly FIFO; the pool is
     4 slots.
   - **Render-texture reads: the global map's cpuCopy (OT3-254, 2026-11-27).**
     `globalmap.cpp` attaches an osg::Image beside the overlay texture on each explored cell's
     camera (`requestOverlayTextureUpdate(cpuCopy)`); OSG's RenderStage `glReadPixels` the viewport
     into it after the camera's stage (the engine's only FBO read), and `copyResult` copies it into
     `mOverlayImage` (what a save writes) two update traversals after the camera drew. On WebGPU
     that FBO read hit the quiet hidden GL context: the image held junk and the saved overlay lost
     the session's exploration. Now the bridge (`watchCpuCopy`, when the camera's pass begins)
     allocates the image as RenderStage will (same size, so OSG keeps the buffer), claims the
     buffer (`glReadPixels` then routes `ReadRoute::Rtt`: the FBO read is skipped), asks
     `readback::requestTexture(texture, viewport)`, and wraps the camera's update callback in
     `HoldForCpuCopy`, which holds `copyResult` while the read is in flight (`holdForRtt`, at most
     `kRttHoldMaxFrames` = 120). The scene encodes the copy once that camera's pass is over
     (`readAfterPass` -> `flushReads` at the next pass on another target or at the frame's end,
     before the hooks and the submit). The readback is RGBA in GL row order with the texture's alpha
     (`unpack` on a RenderTexture), copied row for row into the image (`copyIntoImage`). A read whose
     texture never ends a pass again is dropped after 120 frames and reported failed. globalmap.cpp
     is not edited.
   - Linked check (2026-11-23, toolchain image): a tiny program linked with `wg_readpixels.o` has no
     `_glReadPixels` JS import left, only `_emscripten_glReadPixels`.
4. **Not reintroduced**: the local-map GPU readback diagnostic (removed by OT3-521). Nothing reads
   back per cell; a test checks the readback code never mentions the local map.
5. **Harness**: `selftest.mjs` and `f10-gate.html` no longer exist (DC9/DC10, OT3-240/241) and no
   harness/page JS uses `GLctx` (pinned by `server/test/webgpu-logic.test.ts`), so **no pixel probe
   export is needed**: the one probe that reads pixels, `frameStats` in mp-harness.mjs, decodes a
   CDP `Page.captureScreenshot` PNG in the page. That capture is compositor-level (it reads the
   composited page, so a WebGPU canvas layer is in it), as in smoke.mjs and verify-browser.mjs:
   no change. The surface is configured `RenderAttachment | CopySrc`, opaque
   (`omw_webgpu.cpp configure()`).

**Left (needs an `OMW_WEBGPU=1` bake):** F12 and a save thumbnail on WebGPU (the log shows
`answered from a canvas grab` and `answered from a pre-GUI grab`; the thumbnail has no menu in it);
explore a cell, save, reload: the global map keeps it (`[gpu] global map overlay read back from
WebGPU (cpuCopy)`, no `readback failed`/`still pending`); s11/s46/s171/s172/s174/s181 CDP screenshots
non-black in `HARNESS_RENDERER=webgpu`.

## Spike and decision (2026-11-02)

Status: written 2026-11-02 on branch `ot3-webgpu`. This is a desk spike. No route was built or
booted, so the "reaches the main menu" acceptance item is replaced by the written blockers
below. That is deliberate: per CLAUDE.md, image builds are hours long, and the case for WebGPU
fails before any build is needed (see WG2).

## WG1: what we render today

Measured from the tree:

| item | value | where |
|---|---|---|
| GL target | WebGL2 only (`-sMAX_WEBGL_VERSION=2 -sMIN_WEBGL_VERSION=2 -sFULL_ES3=1`) | `wasm-build/link-openmw.sh:209` |
| OSG profile | GLES2+GLES3, fixed-function off | `wasm-build/build-osg.sh` |
| OSG patch for the web | 746 lines (State, GLExtensions, FBO, Texture, Texture2D, RenderStage) | `wasm-build/patches/osg-emscripten.patch` |
| `__EMSCRIPTEN__` sites in renderer code | 88 (mwrender, sceneutil, shader, fx, resource, terrain) | grep |
| scene shaders | 76 files | `openmw/files/shaders` |
| post shaders | 4 `.omwfx` | `fsroot/resources/vfs/shaders` |
| JS-side GL hooks | getContext wrapper (anisotropy ext, GPU name logging), context-loss handling | `play/index.html` ~375-440, ~1238 |
| frame telemetry | `[telemetry] fps= worstFrameMs= pumps= frameMs=` once a second; `frameMs` is engine CPU ms per pump | `play/index.html` ~795-810 |

What the repo does **not** have: a draw-call or state-change counter, or a GPU timer query.
The telemetry splits CPU-bound (high `frameMs`) from GPU/compositor-bound (low `frameMs`, low
fps), but no stored log in the tree records that split for a real scene. The cost of a draw call
under WebGL2 is therefore not known for our scenes. This is the first unknown below.

## WG1: what WebGPU would buy us

| promised gain | does it apply to us? |
|---|---|
| Lower CPU cost per draw (no per-call GL validation, pre-baked pipelines, bind groups) | Only if we are CPU-bound in draw submission. That is unmeasured (see above). Typical public claims of 2-10x lower submission cost come from engines written for the API (render bundles, persistent bind groups). OSG issues draws one StateSet at a time, so a backend under OSG keeps most of the per-draw state churn. The likely gain is small without restructuring the cull/draw. |
| Compute shaders (GPU particles, water ripples, culling) | Real but optional. Water ripples (WG8) already run as a fragment ping-pong on WebGL2. |
| MSAA under post-processing | WebGL2 already has multisampled renderbuffers plus `blitFramebuffer`. The current limit is in our FBO path, not in WebGL2. It can be fixed without WebGPU. |
| Fewer WebGL2 workarounds | Route A keeps them all. Route B swaps them for a new set: WGSL, bind-group layouts, pipeline caching, and readback via mapAsync. |
| Better multithreading (OffscreenCanvas on a worker) | WebGL2 on OffscreenCanvas already works in all three engines. This is not unique to WebGPU. |

Net: none of the gains is proven for our workload, and the biggest one (CPU per draw) is
unmeasured and mostly blocked by OSG's architecture.

## WG1: the routes

### A. ANGLE's WebGPU backend under the unchanged OSG GLES path

- Status: experimental. `EGL_ANGLE_platform_angle_webgpu` is still a draft (last revision May
  2025). WebKit added a build flag for the backend in Sept 2026. It ships as a default in no
  browser.
- Cost: ANGLE has never been built as a wasm64 library calling emdawnwebgpu, and nobody
  publishes such a build. Estimate 6-10 engineer-weeks to get there, plus ongoing upkeep while
  the backend is in flux.
- Payload: ANGLE (translator plus renderer) adds several MB of wasm. Our own GL-to-GLSL
  translator stack would then be translated twice: GLSL ES to WGSL in wasm, then WGSL to the
  native API in the browser.
- Gain: close to none. Each GL call still validates in ANGLE, now in wasm and without the
  browser's native fast paths. Expect frame time equal to or worse than WebGL2.
- Risk: high. Reach is limited to WebGPU browsers.
- Blocker for a boot spike: no buildable wasm64 ANGLE+wgpu configuration exists to start from.

### B. Our own WebGPU renderer for OSG against emdawnwebgpu

- Toolchain: `--use-port=emdawnwebgpu` replaces the deprecated `-sUSE_WEBGPU`. emdawnwebgpu
  lists MEMORY64 among the settings it handles, and emscripten has a `browser64` WebGPU test.
  Pthreads with `-fwasm-exceptions` has no published confirmation. Unconfirmed until built
  (this would be WG3).
- Work: replace the GL parts of osg::State/FBO/Texture/RenderStage with a recording backend
  (VSG's `State`/`RecordTraversal` is the model), pipeline caching keyed on StateSet, uniforms to
  UBO bind groups, and readback (WG12). Shaders: 76+4 GLSL ES 3.00 files with OpenMW's
  `@define` permutations go to WGSL. An offline glslang to SPIR-V to Tint/naga bake of every
  permutation is the only sane option. A runtime translator in wasm costs several MB. Note
  that OpenMW builds shader permutations from settings at runtime, so the bake has to list
  them all.
- Estimate (one engineer, from the WG tickets): WG3 build 1-2 wk, WG4 device 1-2, WG5 shaders
  4-6, WG6 core scene 6-10, WG7 sky 2, WG8 water 2-3, WG9 shadows 2-3, WG10 post 2-3, WG11
  GUI/maps 2-3, WG12 readback 1-2, WG13 selection 1-2, WG14 harness 1-2, WG15 measure 1,
  WG16 rollout 1. **Total about 27-42 weeks**, plus keeping two renderers in step with every
  later engine change.
- Risk: high (the largest diff on the branch, and an OSG fork that diverges further).
  Medium-high reach.

### C. Stay on WebGL2

- Cost: 0. Optional: 1-2 weeks to instrument draw calls and GPU time (see unknowns), and to fix
  MSAA under post on WebGL2 directly.
- Reach: every browser we support today, including Linux Chrome/Firefox and Firefox Android,
  where WebGPU is still partial.

### Browser reach for WebGPU (late 2026, from public status pages)

| browser | WebGPU |
|---|---|
| Chrome/Edge/Brave desktop | Windows, macOS, ChromeOS yes; Linux only on some Intel/NVIDIA setups |
| Chrome Android | Android 12+ with Qualcomm/ARM GPUs |
| Firefox | Windows (141+), Apple Silicon macOS (145+); Linux/Android/Intel Mac behind flags or Nightly |
| Safari | macOS/iOS/iPadOS 26 |

We did not verify optional-feature coverage per browser. `texture-compression-bc` is
desktop-only (mobile has ETC2/ASTC; our DDS assets are BC). `float32-filterable`,
`clip-distances` and `depth32float-stencil8` are each optional. A WebGPU route needs either all
of them or a fallback for each. The BC gap alone means mobile WebGPU needs CPU decompression
or a second texture set.

### Unknowns

1. Is a real scene (Balmora, Vivec, a TR city) CPU-bound in GL submission? This needs
   draw-call and state-change counters per frame plus `EXT_disjoint_timer_query_webgl2`
   where available. This one unknown decides whether B could pay off at all.
2. Does emdawnwebgpu work with MEMORY64 + pthreads + wasm EH together? A one-day hello-triangle
   in `emscripten/emsdk:6.0.1` would answer it.
3. The size of the full shader permutation set after a WGSL bake.
4. How ANGLE's wgpu backend matures. Watch for it becoming non-experimental.

## WG2: decision

**Recommendation: Route C, stay on WebGL2. Close the WebGPU module for now. WebGL2 stays the
only renderer.**

Why:
- The gains are unproven for us. The headline gain (CPU per draw) is unmeasured, and under
  OSG's per-StateSet draw model it would mostly not materialise without a scene-graph rewrite.
- Route A gives no performance win and depends on an experimental backend with no wasm64 build.
- Route B costs about 27-42 engineer-weeks plus a permanent second renderer. Its reach is
  narrower than what we ship today, because WebGL2 must remain the fallback anyway.
- MSAA under post and the cheaper effects can be done on WebGL2.

Rejected: A (no gain, experimental, large payload); B (cost and upkeep far above any
demonstrated benefit).

The acceptance fields for wasm size delta, boot time delta and frame time delta are **not
measured**, because no route was built. The decision does not depend on them: A cannot be
faster than native WebGL2, and B's cost dominates unless unknown 1 shows a large CPU-bound
share.

What would change it (the triggers for reopening):
1. Instrumented frames show more than about 40% of frame time in GL submission/validation on
   target hardware, in common scenes, after cheap WebGL2 fixes (batching, fewer state changes).
   That reopens B, scoped first to WG3-WG6.
2. ANGLE's WebGPU backend leaves experimental status and a wasm64 build exists upstream. That
   makes A a cheap compatibility path, though still not a performance one.
3. A browser we must support deprecates or caps WebGL2 (none has announced this).
4. A feature we want can only be done with compute (for example GPU-driven culling for TR-scale
   cells) and has no acceptable WebGL2 approximation.

Owner sign-off is still needed. This document is the input, not the sign-off.

## What this meant for WG3..WG16 (superseded 2026-11-13, see the status table at the top)

| ticket | disposition |
|---|---|
| WG3 Build: emdawnwebgpu on wasm64 | Defer. Keep only the one-day hello-triangle probe (unknown 2) as an optional spike. |
| WG4 Device bring-up | Defer (until trigger 1 or 4). |
| WG5 Shaders GLSL to WGSL | Defer. |
| WG6 Core scene | Defer. |
| WG7 Sky and weather | Defer. |
| WG8 Water (compute ripples) | Defer. |
| WG9 Shadows | Defer. |
| WG10 Post / MSAA under post | Cancel as WebGPU work. Refile "MSAA under post-processing" as a WebGL2 ticket. |
| WG11 GUI and maps | Defer. |
| WG12 Readback | Defer. |
| WG13 Renderer selection | Defer. Only meaningful once a second renderer exists. |
| WG14 Harness and CI modes | Defer. |
| WG15 Measure WebGPU vs WebGL2 | Repurpose now as "measure WebGL2 frame cost": draw-call/state counters plus GPU timer in telemetry. This produces trigger 1's evidence. |
| WG16 Rollout | Cancel. Recreate if the module is reopened. |

Sources: Emscripten WebGPU bindings README and `browser64` tests; Dawn `src/emdawnwebgpu`;
ANGLE `extensions/EGL_ANGLE_platform_angle_webgpu.txt`; WebKit bug 325140; web.dev "WebGPU is
now supported in major browsers"; gpuweb Implementation Status wiki.
