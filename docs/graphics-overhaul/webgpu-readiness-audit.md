# WebGPU readiness audit: where WebGPU still differs from WebGL2 for a player (pass 304)

Status: notes only (OT3-1065). Read at `cd9e05957` (OpenTES3 head, 2026-12-13). Context: live engine
`541aa95e601e` with WebGPU the default for all six browser families (config `[renderer] webgpu="default"`,
DECISIONS-PENDING row 29); players report freezes on load and textures/meshes not loading. Fix agents own
`wasm-build/webgpu`; this note only reads it. Sources: `wgpu_scene.cpp`, `scene_logic.{hpp,cpp}`, `wg_post.*`,
`wg_glquiet.*`, `omw_webgpu.cpp`, `play/index.html`, and passes 176 (`webgpu-pipeline-prewarm-plan.md`),
271 (`webgpu-default-risks.md`), 273 (`webgpu-float32-filterable.md`), 278 (`webgpu-permutation-budget.md`).

## 1. Where the bridge draws less than WebGL2 (code paths)

| # | path (file) | what WebGL2 does | what WebGPU does | player sees | telemetry today |
|---|---|---|---|---|---|
| D1 | `[gpu] wgsl miss` (`wgpu_scene.cpp` ~1430, `moduleFor`) | links any GLSL permutation at run time | draws only programs in the baked WGSL corpus; a define set the bake never saw is **not drawn** | **meshes missing** (objects, foliage, water, effects) wherever a new define set appears (mods-free but new tier/setting combos, new effect paths, MSAA/A2C precedent OT3-1601) | console `missingModules=` only |
| D2 | `[gpu] texture skipped` (`Conversion::Unsupported`, ~2032) | uploads any GL format | a format the upload plan cannot convert is skipped | **textures missing** (black/white or default) | console only |
| D3 | `[gpu] texture missing: sampler` (~3476) / `not bindable as declared` (~3498) | GL default texture unit 0 | binds the 1x1 default; counted `missingTextures` (OT3-1788 fixed the sky moon case at head, not live) | wrong/flat surfaces | console `missingTextures=` only |
| D4 | `StreamRate::Unsupported` (~2432): attribute divisor > 1 | draws | draw skipped (engine sets none today) | none known | `skipped=` console |
| D5 | `Topology::Unsupported` / zero count (~4605) | draws | draw skipped | none known | `skipped=` console |
| D6 | `[gpu] uniform not found` (~3186) | uniform present | value missing from the block (zero) | wrong shading on that program | console `missingUniforms=` |
| D7 | occlusion queries unavailable (~1013) | sun flash/glare via queries | **no sun glare/flash** when mapAsync occlusion fails | no sun glare | console once |
| D8 | post targets not created (~5301) | — | **scene draws nothing that frame** | black frame(s) | console |
| D9 | shadow map array not created (~2200) | shadows | no shadows | flat lighting | console |
| D10 | opaque depth not written (~5232/5250) | water/refraction depth | water edges/soft particles wrong | visual | console |
| D11 | `wg_glquiet`: hidden GL uploads shrunk, draws/clears/blits skipped | — | by design (WebGPU owns the scene); the global map overlay is read back from WebGPU | map overlay correct only via the readback path | `[gpu] hidden GL` line |

"unused" (`MissKind::Unused`, a uniform/sampler GL itself never reads) and "glDefault" (never set, GL default
used) are **not** player-visible: they are the bridge matching GL, and must not be counted as parity failures.
Only `missing*`, `missingModules`, `skipped` and texture-skipped are real differences.

## 2. First-load cost (the "freeze on load" class)

- Every render pipeline is created **synchronously** (`wgpuDeviceCreateRenderPipeline`) on the first draw that
  needs it; `createRenderPipelineAsync` is used nowhere (pass 176). Harness: 13-70 pipelines before warm-up,
  up to 45 in one frame. On Windows D3D/FXC and Metal iGPUs that is 50-500 ms each: a 2-45 s frame, matching
  live `worstFrameMs` outliers and the current freeze reports. WebGL2 has the same class (program links), but
  ANGLE's cache and the browser's GLSL cache are warm across visits; WebGPU's pipeline cache is not persisted.
- Shader modules are compiled on first use too (`moduleFor`).
- **Fix (P0, before WebGPU stays default):** the loading-screen prewarm in `webgpu-pipeline-prewarm-plan.md`
  (create the captured keys async behind the load screen), or at minimum async creation with the draw skipped
  for that frame (a one-frame pop instead of a freeze).

## 3. Memory and download

- WGSL corpus is downloaded by every WebGPU client: 2.92 MB brotli at head, ~4.9 MB with hotfix-15's
  sceneDither keys (pass 278); WebGL2 players never need it. On a slow link this is seconds added to the load.
- WebGPU keeps the decoded CPU copy of every image (K1 excludes WebGPU) plus 256 MiB buffer arenas: higher
  peak memory than WebGL2 for the same scene; on Safari macOS and Android the tab is killed, not device-lost,
  so the page never falls back (pass 271).
- **Fix (P1):** stream WGSL per program/area or split the pack by tier; budget arena size by `deviceMemory`.

## 4. Adapter / browser gaps (pass 271, still true)

- Only Chrome on Linux / Intel Arc / Dawn Vulkan is ever proven. Firefox (wgpu/naga) has zero proof:
  **exclude `firefox` from `webgpuFor`** (config only). Safari macOS: unproven, tab kills invisible.
- Required feature is only `texture-compression-bc`; ARM/iOS fall back cleanly. iGPU device loss is sticky
  14 days to WebGL2 (OT3-1499).
- No GPU timer on the WebGPU telemetry line (`gpuMs=-`), so parity is fps/frameMs only.

## 5. Ranked by player impact

| rank | item | impact | must fix before WebGPU stays default? |
|---|---|---|---|
| 1 | Synchronous pipeline/module creation (sec. 2) | multi-second freezes on load and on first entry to each cell type, worst on Windows iGPU / Mac | **yes** (prewarm or async + skip) |
| 2 | D1 wgsl miss / D2 texture skipped / D3 missing texture | invisible meshes, missing textures: exactly the live report | **yes**: no counter reaches telemetry, so we cannot even see the rate. Ship the counters first, then fix the misses they name |
| 3 | Missing parity counters on `[telemetry]` (sec. 6) | blind to 1-2 | **yes** (cheap, page + engine field) |
| 4 | Firefox unproven | possible silent wrong pixels / pipeline errors | **yes**, config-only exclusion |
| 5 | D8 post targets / D9 shadows / D10 depth fail paths | black frames, no shadows on weak devices | no (rare), but count them |
| 6 | WGSL download 3-5 MB, extra memory | slower first load, tab kills on low-RAM | no; P1 |
| 7 | D7 no sun glare without occlusion | cosmetic | no |
| 8 | D4/D5 unsupported stream/topology | none today | no |

## 6. Counters that would prove parity in live telemetry

Today the WebGPU `[telemetry]` line carries only `draws= gpuMs=- pipelinesNew= pipelineMs=`. Add per 5 s window
(sums, not means, as OT3-1649 learned):

- `wgSkip=` draws skipped (D1 + D4 + D5), `wgMissMod=` missingModules, `wgMissTex=` missingTextures,
  `wgTexSkip=` textures skipped (D2), `wgMissUni=` missingUniforms; `glDefault*`/`unused*` stay console-only.
- `keptDraws=` (draws reusing a kept record) beside `draws=` so a cull/record bug shows as a ratio drop.
- `wgFail=` one-shot flags: postTargets, shadowArray, opaqueDepth, occlusion.
- A "boot never reached a frame" sticky mark (pass 271 ticket 2) so tab kills count as failures.

## 7. Proposed gate before any future renderer-policy change

Harness (one lane, `HARNESS_RETRY=0`, Arc GPU, idle machine), on the RC head both renderers:
- s1010 (post), s1011 (GUI), s1012 (depth), s1013 (soft), s1613 (fallback both legs), s989 renderer A/B,
  s990 look A/B, s994 far shore, s1280 draw-up; every scenario must log **0 `wgsl miss`, 0 `texture skipped`,
  `missingTextures=0`, `skipped=0`** for the whole run (glDefault/unused allowed), and `[gpu] pipelines created
  after warm-up` <= 12 with no single frame over 250 ms of `pipelineMs`.
- Pair verdicts per OT3-1450 (sky and ground reported apart).

Live telemetry (once sec. 6 ships), over 24 h of the family being changed, at least 200 sessions:
- `wgMissMod`, `wgTexSkip`, `wgMissTex`, `wgSkip` = 0 in >= 99% of windows; any non-zero names a ticket.
- `worstFrameMs` p95 on WebGPU <= WebGL2's p95 for the same family/tier; no window with
  `pipelineMs` > 2000.
- `rFallback` + `failed-this-tab` rate < 2% of WebGPU boots; `gpuLost` < 0.5% of sessions.
- frameMs p50 WebGPU <= 1.05x WebGL2 for the same tier and gpu class.
A renderer-policy change (adding a family to `webgpuFor`, or making it default) waits until both halves hold;
the live config should be rolled back to WebGL2 for a family that breaks any threshold (config only, no rebake).

## Recommendation now

The live default fails gate items 2-3 by construction (no counters) and item 1 (sync pipelines) is the likely
cause of the load freezes. Recommended to the maintainer: (a) drop `firefox` from `webgpuFor` now; (b) consider
WebGL2 default (`webgpu="opt-in"` or narrow `webgpuFor` to chrome-desktop/edge) until the prewarm and the
parity counters ship; (c) tickets: telemetry parity counters (P0), pipeline prewarm OT3-1649 (P0).
