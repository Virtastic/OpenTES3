# WebGPU render-target out-of-memory step-down (pass 314, OT3-1065, notes only)

> **Rebuild (pass 328): to be extended, step 1.** The new buffers need the same out-of-memory answer; theirs is to give the group back to the old path.

Implementation design for top-5 item 2 of pass 309 ([`webgpu-memory-and-rt-failures.md`](webgpu-memory-and-rt-failures.md)),
left open by OT3-1799. Head read: `e0ef17a5f`. No code from this ticket; estimates are marked as such.
**Pass 321:** built as OT3-1822 (`0f4685e74`) and OT3-1732 (`5991fc15e`), unproven. None of its figures used `usedMb`, so all stand.
Until [`canvas-size-one-owner.md`](canvas-size-one-owner.md) lands, P is the *engine's* size, which can exceed the clamped canvas.

## 1. What we have now

- No render-target creation in the WebGPU bridge is inside an error scope. `grep ErrorScope wasm-build/webgpu`
  finds nothing. An out-of-memory on `wgpuDeviceCreateTexture` returns an *invalid* texture object (not null in
  Dawn/browsers), and the error reaches `onUncapturedError` (`omw_webgpu.cpp:250`) as type OutOfMemory.
- The page (`play/index.html:2631 omwWebGpuError`) counts it like any error. Either `omwGpuErrorFatal` sends the
  tab to WebGL2, or every later frame that binds the invalid texture adds validation errors until
  `OMW_GPU_ERROR_LIMIT` (30 in 10 s) trips `gpu-errors`. Neither path retries the target smaller.
- If the browser loses the device over it, `omwWebGpuDeviceLost` -> `omwWebGpuFail('device-lost')`, and
  `omwGpuFailVerdict` may remember it for `OMW_GPU_FAIL_KEEP_MS` (14 days, line 2168) when it happens within
  120 s of start. Most OOMs happen at boot, so this window catches them: one oversized canvas locks the browser
  out of WebGPU for two weeks.
- Safari macOS and Android Chrome often kill the tab outright on GPU OOM. Nothing is recorded, and the next
  boot does the same thing.

## 2. Every render target, with its size per tier

C is the bytes per pixel of the scene colour: 4 (RGBA8) or 8 (RGBA16F with HDR, high tier on discrete GPUs).
P is the scene pixel count: canvas x DPR x `internal render scale`, then squared SSAA. ms is the scene MSAA
sample count (MsaaPlan). The tier values come from the `TIER` table at `play/index.html:3825`.

| # | target | where created | formula (bytes) | low | mid | high |
|---|---|---|---|---|---|---|
| T1 | shadow map array, main view | `wg_shadows.cpp createShadowMap` (line 74) | res^2 x maps x 4 (Depth32F) | 2048^2x1x4 = 16 MiB | 2048^2x2x4 = 32 MiB | 4096^2x2x4 = 128 MiB |
| T2 | shadow map, water reflection view | same, a second ViewDependentData | as T1 | 16 | 32 | 128 |
| T3 | shadow map, local map view | same, a third | as T1 (only while the map renders) | 16 | 32 | 128 |
| T4 | post scene colour + depth | `wg_post.cpp createPostTargets` (lines 120-122) | P x (C + 4) | 2.07 MP x 8 = 16 MiB | 16 | 2.07 x 12 = 24 MiB |
| T5 | MSAA colour + depth (+ normals) | lines 126-135 | P x ms x (C + 4 [+4]) | 0 (no MSAA) | 4x: 2.07 x 4 x 12 = 95 MiB | 4x: 2.07 x 4 x 16 = 127 MiB |
| T6 | normals (SSAO/god rays) | line 132 | P x 4 | 0 | 8 | 8 |
| T7 | ping-pong x3 (post chain: bloom, haze, filmic, SMAA) | line 138 | 3 x P x C | 24 | 24 | 48 |
| T8 | opaque depth copy (OT3-984, refraction/soft particles) | line 344, lazy on first use | P x 4 | 8 | 8 | 8 |
| T9 | water reflection colour + depth | `wgpu_scene.cpp` RTT textures (createTexture, line 2127 usage) and `depthFor` (line 2510) | rtt^2 x (C + 4) | 512^2 x 8 = 2 MiB | 1024^2 x 8 = 8 | 1024^2 x 12 = 12 |
| T10 | water refraction colour + depth | same | rtt^2 x (C + 4) | 2 | 8 | 12 |
| T11 | sky RTT | same, `sky rtt resolution = 512 256` | 512x256 x 8 | 1 | 1 | 1 |
| T12 | ripple map | same | rippleMap^2 x 8 (RGBA16F est.) | 2 | 8 | 8 |
| T13 | swap-chain (surface) | canvas configure | canvas px x 4 x 3 (browser-owned) | 25 | 25 | 25 |

All figures at 1920x1080 are estimates from the formulas, not measured. Typical totals: low about 0.13 GB,
mid about 0.3 GB, and high with HDR and 4x MSAA about 0.65 GB. That is before textures (WebGPU CPU and GPU
memory, pass 311). At the 9144x3936 (36 MP) canvas from pass 309 with high settings, T4-T8 alone are
36M x (12 + 64 + 4 + 24 + 4) = about 3.9 GB, which no GPU here survives. The canvas clamp (pass 309 item 1)
is the first line of defence. The step-down catches what the clamp cannot know: the GPU's real budget,
other tabs, and integrated GPUs sharing system RAM.

## 3. Where to wrap: one scope helper, five call sites

Add a helper in a new `wg_rtguard.{hpp,cpp}` (test-hook rules: bodies in the `.cpp`):

```cpp
namespace omw::wg::rt {
  enum class Target : uint8_t { ShadowMain, ShadowRefl, ShadowLocal, PostScene, PostMsaa, PostNormals,
                                PostPingPong, OpaqueDepth, WaterRefl, WaterRefr, Sky, Ripple, OwnedDepth };
  // pushErrorScope(OutOfMemory) then pushErrorScope(Validation); returns a token.
  Token begin(Target, std::uint64_t bytes);
  // pops both scopes. The callbacks run later (async, next tick); on OutOfMemory they call
  // onOom(target, bytes, generation).
  void end(Token);
  bool poisoned(Target);      // true from the OOM callback until the target is recreated at the next step
  std::uint32_t generation(); // bumped on every step; a late callback for an old generation is ignored
}
```

The call sites. Each one brackets only its `wgpuDeviceCreateTexture` calls (views are created inside the same
bracket):
1. `wg_shadows.cpp createShadowMap`: one bracket per view (T1-T3). The Target comes from the label.
2. `wg_post.cpp createPostTargets`: one bracket per group (T4, T5, T6, T7), so the ladder knows which group
   failed. `encodeOpaqueDepth`'s lazy create (T8) gets its own bracket.
3. `wgpu_scene.cpp` render-attachment branch of `createTexture` (usage includes RenderAttachment, line 2127):
   T9-T12. Water, sky and ripple are told apart by the osg::Camera's RTT role, which the bridge already
   tracks for the scene pass.
4. `wgpu_scene.cpp depthFor` (T9/T10 depth, owned depth).
5. Plain sampled textures (the 2138/2160 upload paths) stay **out** of this design. Pass 311's K1 and texture
   budgets cover them. Their OOM still goes to the uncaptured path as today.

Rules:
- **Poisoned targets.** A poisoned target's passes are skipped: the shadow pass treats the map as "no shadow",
  water draws the sky-only fallback, and post goes straight to the swap chain. So the invalid texture is never
  bound and causes no validation error storm. This matters because the error-scope callback arrives one or two
  frames after the create. For those frames the target is used once or twice, and those validation errors are
  caught by the Validation scope only when they happen inside it. So the frames between create and callback
  also run inside an `OutOfMemory|Validation` scope pair around the pass encode of the new target
  (`rt::guardPass(Target)`), for at most 3 frames after a create.
- **Never inside the frame's command encoding for the swap chain.** Creation happens at resize, at a settings
  change, or on first use (T8). All of these already run outside `drawFrame` encoding, except T8, which is
  created before its encoder begins.
- **Uncaptured errors still count.** Anything outside the brackets keeps OT3-255's counting. The guard only
  takes the OOMs it caught.

## 4. The step-down ladder

The order is chosen by **bytes freed per unit of visible loss**, cheapest look first. Each rung is a cap the
bridge applies before recreating. The caps are a struct `rt::Caps`, read by `createShadowMap`,
`createPostTargets` and the RTT branch. On a failure the guard moves one rung, bumps `generation`, recreates
only what that rung touches, and retries once. If the same Target fails again, it moves to the next rung.

| rung | cap | frees (high, 1080p, est.) | needs reload? | applies |
|---|---|---|---|---|
| R0 | none (tier defaults) | 0 | | |
| R1 | MSAA off (`plan.sceneSamples = 1`; SMAA in the post chain keeps edges if on) | T5: about 127 MiB | no: recreate post targets | always first when P x ms is large; it is the largest single block above 1 MP |
| R2 | shadow res halve: 4096 -> 2048 (low/mid start at 2048 and go to 1024) | T1-T3: 96 MiB per view at high | no: recreate shadow maps | |
| R3 | secondary shadow views off (water reflection and local map views use no shadow) | T2+T3: up to 64 MiB | no | |
| R4 | render scale x0.75 (`internal render scale`, already a live setting) | T4-T8: about 44% | no: the scene-scale resize path | the canvas stays full res, so the HUD stays sharp |
| R5 | water RTT halve: 1024 -> 512 (then reflection off: sky-only, "reflection detail = 0") | T9/T10: about 18 MiB | no | |
| R6 | SSAO, normals and god rays off (normalsTarget false) | T6 + normals MSAA: 8+ MiB, plus a pass | no | |
| R7 | render scale x0.5 (of the canvas) | T4-T8: a further 55% | no | |
| R8 | HDR off (scene colour RGBA8: C 8 -> 4) | T4/T7/T9/T10: about 35% of what is left | **yes**: the pipelines are keyed on the colour format. The page reloads this tab with `?hdr=0` kept in sessionStorage | |
| R9 | shadows off | T1: all of it | no | |
| R10 | WebGL2 for **this tab only**: `omwWebGpuFail('rt-oom', ...)` with a non-sticky reason | everything | reload | last |

Notes on the order:
- R1 before R2: at high, MSAA costs about as much as all the main-view shadows, and SMAA hides most of its
  loss. At 4K, MSAA is 4x larger than the shadow maps.
- R4 before R5/R6: the screen-sized targets scale with P. A 0.75 scale removes more than the whole water
  budget, and players lose less look from it than from losing reflections.
- HDR is late because it is the only rung (apart from WebGL2) that reloads.
- **Target-aware skip.** If the failing Target is a shadow map, start at R2 (skip R1). If it is
  PostScene/PostMsaa/PostPingPong, start at R1 and skip R2/R3 until R4 has been tried. If it is water or
  ripple, start at R5. This is the "which group failed" output of the brackets in section 3. A **budget hint**
  sets the rung directly: from the failed target's bytes and the bytes already allocated (the guard sums
  `bytes` for live targets), the chooser picks the first rung whose estimated total is at most 75% of the
  total at the point of failure. It does not walk one rung per failure.

## 5. The page: counted apart from device loss

New callback, `window.omwWebGpuRtOom(target, bytes, rung, generation)`, called by the guard via `EM_ASM` after
each step:
- It logs `[gpu] rt-oom target=<name> bytes=<n> -> rung R<k> (<cap>)`. That is a console and log line only:
  **no HUD text** (clean-HUD rule). The existing out-of-memory overlay shows only for R10.
- `r.rtOom = { n, rung, last }` on `window.__omwRenderer`.
- It never calls `omwWebGpuFail` below R10. R10 uses reason `rt-oom`. `omwGpuFailSticky('rt-oom')` stays
  false, so `omwGpuFailVerdict` returns '' and **opentes3.gpuFailed is never written**: there is no 14-day lock.
- **A device loss that follows an rt-oom.** If `omwWebGpuDeviceLost` fires within 10 s of an rt-oom callback,
  the page treats it as `rt-oom-lost`: non-sticky, reload at rung+1. It does not record a strike or
  remember a failure. This is a two-line check before the existing verdict: `ctx.afterRtOomMs < 10000`.
- **Remembered rung (short, per adapter).** `localStorage opentes3.gpuRtRung = {rung, at, adapter, px}` is
  kept for 3 days. On the next boot with the same adapter name and a canvas no larger than `px`, the engine
  starts at that rung (`Module.omwRtStartRung`, read by `_omw_webgpu_start`), so the player does not hit the
  OOM every visit. It is cleared when the player picks any graphics setting in Settings, when the adapter
  changes, or when 3 days pass. It never selects WebGL2 by itself: R10 is not remembered.

## 6. Telemetry field

Extend `omwWgpuHealthTelemetry` (`play/index.html:601`) with ` rtOom=<n>:R<rung>:<target>`, for example
`rtOom=2:R4:PostMsaa`, or `rtOom=0` when nothing happened. Also add ` rtStart=R<k>` when the boot began from
a remembered rung or a boot-pending marker. The server already stores the perf line verbatim. A readiness
audit threshold (pass 308 style): the share of WebGPU sessions with `rtOom>0` should be below 2%, and R10
below 0.2%.

## 7. Tab-kill boot marker

For browsers that kill the tab (Safari, Android), with no callback:
- Just before `M._omw_webgpu_start()` (around `play/index.html:2614`), the page writes
  `localStorage opentes3.gpuBootPending = {at, rung, px, adapter}`.
- It is cleared at the first "in world and stable" point: 600 presented frames **and** 20 s after the
  placement-done line (whichever is later). This is the same signal that clears the boot-quiet hold.
- On boot, if a marker is present, `now - at < 15 min` and the adapter is the same, the previous WebGPU boot
  died without saying why. The page logs `[renderer] boot-pending: previous WebGPU boot did not finish
  (rung R<k>)` and starts at `chooseRung` with `{tabKill: true}`: R4 plus R2 at once (both caps; about half
  the memory). A **second** consecutive pending marker gives WebGL2 for this session (sessionStorage, reason
  `failed-this-tab:boot-killed`), never localStorage.
- A hidden tab (`document.hidden` at the time of the kill cannot be known) is the false-positive risk: a
  player who closes the tab during loading looks like a tab kill. The 15-minute window plus "one rung, not
  WebGL2" keeps that cost small. `pagehide` clears the marker when the page unloads normally (it does fire on
  close, but not on an OOM kill), and that removes most of the false positives.

## 8. A chooser that can be tested on the host

Pure functions in the page (exported to tests the way `omwGpuFailVerdict` is), with no DOM and no engine:

```js
// bytes per target for a config (section 2 formulas). cfg: {px, scale, ssaa, ms, hdr, normals,
// shadowRes, shadowMaps, shadowViews, rtt, ripple}
function omwRtBudget(cfg) -> { total, byTarget: {ShadowMain:…, PostMsaa:…, …} }
// the ladder applied to a tier config
function omwRtApply(cfg, rung) -> cfg'
// ctx: {cfg, failedTarget, failedBytes, liveBytes, fromRung, tabKill, remembered}
function omwRtChooseRung(ctx) -> { rung, cfg, reload: bool, webgl2: bool }
```

The engine needs no chooser of its own. On an OOM the guard calls the page, the page answers
`Module._omw_rt_set_rung(k)`, and the engine applies `rt::Caps` for k. So the decision logic exists once, in JS.
The C++ side keeps only rung -> caps (a table, unit-testable with the existing `wasm-build/webgpu/test` host
tests).

Test, `server/test/rtoom.test.ts` (it reads `play/index.html` and skips when absent, like the other page
tests). Run it via `ci/capped.sh 4 -- npx tsx --test`:
1. `omwRtBudget(high 1080p HDR 4x)` falls within 5% of the section 2 table.
2. A 36 MP canvas at R0 is over 3 GB. `omwRtChooseRung` with a PostMsaa failure picks at least R4 in one step
   (the budget hint), not R1.
3. A shadow failure starts at R2. A water failure starts at R5.
4. The rung only increases, and R8 sets `reload`. R10 sets `webgl2`, and `omwGpuFailVerdict('rt-oom')` returns ''.
5. A device loss 5 s after an rt-oom gives `rt-oom-lost`, with no strike and no gpuFailed write.
6. Boot marker: one pending marker gives R4+R2. Two give webgl2 for the session only. A marker older than
   15 min, or from another adapter, is ignored.
7. The remembered rung expires after 3 days, a different adapter or a larger px ignores it, and a Settings
   pick clears it.

## 9. Cost, risk, priority

- **Effort:** about 1.5-2 days. Guard and call sites about 0.5 day; the caps plumbing (shadow res, MSAA,
  RTT clamp live) about 0.5; page callback, marker and telemetry about 0.5; tests about 0.3.
- **Frame time:** 0 in steady state. The error scopes exist only at create time and for 3 frames after it.
- **Memory:** it saves memory only on failure. **Download size:** about +3 KB of page and engine code.
- **Needs:** an engine rebake (the bridge C++). No new assets and no new WebGPU pipeline keys (R8's reload
  uses the existing non-HDR keys). It does not change the look on any machine that does not OOM.
- **Browser risk:** async `popErrorScope` ordering. Dawn resolves the scopes in order, so the generation
  counter handles late callbacks. Firefox's WebGPU may report OOM as validation on some drivers. To cover it,
  the Validation scope treats an error message matching `/out of memory|allocation failed|OOM/i` on a
  bracketed create as OOM.
- **Multiplayer risk:** none. It is render-only, and a reload rejoins as today.
- **Licensing:** none.
- **Priority:** P1. It follows the canvas clamp (pass 309 item 1) and sits beside the boot marker. Proof is a
  scenario with a page hook `?rtoomtest=PostMsaa`, which makes the guard treat the next create of that target
  as OOM. It should show the rung line, `rtOom=1:R1:PostMsaa` in telemetry, no `gpuFailed`, and draws > 200
  after the step. One lane on the Arc (s1712's neighbour).
