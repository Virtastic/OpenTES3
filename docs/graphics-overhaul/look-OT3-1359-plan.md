# OT3-1359 underwater wobble: implementation plan (pass 150, notes only)

Source item: `archive/underwater-view-diving.md` U7 (P3, LOOK CALL). Look call text: `look-calls.md`
("OT3-1359 underwater wobble"). This is the plan; the diff is `~/opentes3-work/gfx-diffs-combined/look-OT3-1359.diff` (pass 151, README section there). Nothing here is built until the maintainer
says yes on the look call.

## Summary

One new hidden omwfx technique, `shaders/underwaterwobble.omwfx`, flagged `disable_abovewater`, appended
to the post chain by `PostProcessor::loadChain` exactly the way OT3-1068 appends `edgeaa.omwfx` (before
edgeaa, so the anti-aliasing smooths the warped picture). Both renderers get it for free from that path:
WebGL2 runs the omwfx through `PingPongCanvas`; WebGPU records the same plan through the bridge's
`recordPostCanvas` with the WG5-baked WGSL module, and the bridge already honours `PingPongCanvas::mMask`
(the `CanvasMaskTag` accessor in `osg_wgpu_bridge.cpp`). So there is **no hand-written WGSL** and no new
WebGPU code: the "WGSL port" in the look-call estimate is the existing bake. Estimate drops from 1-2 days
to about 1 day including the test and the Options checkbox.

## What exists today (checked in this tree)

- `renderingmanager.cpp:809-832`: `isUnderwater = mWater->isUnderwater(camera position)` each frame, fed to
  fog and to `mPostProcessor->setUnderwaterFlag(isUnderwater)`.
- `postprocessor.cpp:368`: `mCanvases[frameId]->setMask(mUnderwater, mExteriorFlag)`.
- `pingpongcanvas.cpp:56-61` `setMask`: under water the mask is `Flag_Disable_Underwater`, above it
  `Flag_Disable_Abovewater`; masked techniques are skipped, so a `disable_abovewater` technique costs
  nothing at all above water (no pass, no ping-pong hop).
- `components/fx/parseconstants.hpp:24`: `disable_abovewater` is a parsed technique flag.
- `postprocessor.cpp:1025-1063` `loadChain` / `edgeAntialiasingTechnique` / `setEdgeAntialiasing`: the
  OT3-1068 pattern (hidden internal technique appended after the user chain, live toggle).
- `wasm-build/webgpu/permutations.mjs:483` `omwfxSources` bakes every `shaders/*.omwfx` in the fsroot copy,
  so a new file is picked up by the WGSL bake without a list edit.
- `bloomlinear.omwfx:66-72`: `omw.simulationTime` works in passes on both renderers, but must be read in a
  function, never a file-scope initializer (GLSL ES 3.00).
- Web post-processing ships enabled (`play/index.html:3682`); with `?pp=0` there is no post chain and so no
  wobble, which is correct.

## Files and functions

1. **New `openmw/files/data/shaders/underwaterwobble.omwfx`** plus its fsroot copy
   `fsroot/resources/vfs/shaders/underwaterwobble.omwfx` (the edgeaa test checks the two are identical;
   do the same). Shader:

   ```glsl
   fragment main {
       omw_In vec2 omw_TexCoord;
       void main()
       {
           float t = omw.simulationTime;            // local, not file scope (WebGL2)
           vec2 uv = omw_TexCoord;
           // two slow travelling sines, about 0.15% of the screen at most
           vec2 d = vec2(sin(uv.y * 23.0 + t * 1.3), cos(uv.x * 19.0 + t * 1.1)) * 0.0015;
           // fade to zero at the screen border so clamped edge texels never smear
           vec2 e = smoothstep(vec2(0.0), vec2(0.04), uv) * smoothstep(vec2(0.0), vec2(0.04), 1.0 - uv);
           omw_FragColor = omw_GetLastShader(uv + d * e.x * e.y);
       }
   }
   technique {
       description = "Underwater view wobble (OT3-1359)";
       version = "1.0"; author = "OpenTES3";
       passes = main;
       flags = hidden, disable_abovewater;
   }
   ```
   One texture fetch, two sin/cos, no depth read. Amplitude 0.0015 = 1.6 px at 1080p, period about 5 s:
   gentle by design; the look call screenshots decide the final number.

2. **`components/settings/categories/postprocessing.hpp`**: `mUnderwaterWobble` (bool, default `false`),
   key `[Post Processing] underwater wobble`; documented in `files/settings-default.cfg` beside
   `edge antialiasing` (default off; the page turns it on for the high tier only).

3. **`apps/openmw/mwrender/postprocessor.{hpp,cpp}`**: `sUnderwaterWobbleTechnique`,
   `underwaterWobbleTechnique()` (load, `setInternal(true)`), and in `loadChain` push it after the user
   chain and **before** the edgeaa push, erase-then-insert like edgeaa so it is never doubled.
   `setUnderwaterWobble(bool)` mirrors `setEdgeAntialiasing` (insert before edgeaa if present, else append;
   then `dirtyTechniques()`). Web log line `[pp] underwater wobble on|off` for the scenario.

4. **`apps/openmw/mwrender/renderingmanager.cpp`** (near line 1522): on a `Post Processing` settings change
   call `mPostProcessor->setUnderwaterWobble(...)`, same block as edge AA.

5. **Options checkbox**: `files/data/mygui/openmw_settings_window.layout` next to
   `EdgeAntialiasingButton` (line ~475), `UnderwaterWobbleButton`, label "Underwater ripple"; wired by name
   like edge AA in `mwgui/settingswindow.cpp` (settings-bound button, no new code path). No HUD element.

6. **Page flag, `play/index.html`** in the `[Post Processing]` defaults block (line ~3694): nothing is
   written unless asked, so the engine default (off) stands:
   - `?uwwobble=1|0` writes `underwater wobble = true|false` for one boot (QA, A/B).
   - Only after a "yes" on the look call: the high tier (`__tier === 'high'`, line ~3363) writes
     `underwater wobble = true` as a defaults layer, so a player's saved Options choice still wins.
   Until then the shipped default is **off on every tier**.

7. **WebGPU**: no code. The WG5 bake picks the file up via `omwfxSources`; the bridge records it in the
   ping-pong plan and skips it under the mask. Check after the bake: the module hash appears in the WGSL
   spec, and the "module missing" fallback (`wg_post.cpp` encodeBlit) does not fire in the log.

## Third person

U7 said "never in third person when only the camera is under". The mask follows the **camera**, which is
right for a screen effect: what is on screen is seen through water. The reverse case (player under,
camera above) gets no wobble, also right. Keep the camera rule; no actor check.

## Frame cost

Fullscreen pass, 1 fetch per pixel, plus one extra ping-pong hop (read + write of the scene target).
Bandwidth: 1080p RGBA8 ~16 MB/frame, RGBA16F (`?floatscene=1`) ~33 MB/frame.

| GPU | 1080p | 1440p | notes |
|---|---|---|---|
| Arc A750 (lab) | ~0.03-0.05 ms | ~0.06-0.08 ms | noise in the s994 frame budget |
| Intel UHD 620 / Iris Xe class | ~0.3-0.5 ms / ~0.15-0.25 ms | ~0.6-0.9 ms / ~0.3-0.4 ms | bandwidth bound; why it is high tier only |

Above water: 0 ms (masked, no pass). Under water the scene is cheaper than above anyway (fog, U6 draw
cull), so the net under-water frame is still faster than a dry frame. Estimates from the edgeaa pass
(one fetch more than this one is several fetches) scaled by fetch count; to be measured by the scenario
below with `DRAWUP_QUERY` timers, not assumed. Memory: 0 (reuses ping-pong targets). Download: <1 KB.

**Cheaper variant (if the hop shows on iGPU):** fold the UV offset into `edgeaa.omwfx` behind a
`uUnderwaterWobble` uniform and `omw.isUnderwater`; no extra hop. Rejected as the first step because it
couples two toggles and makes the wobble disappear when a player turns edge AA off.

## Risks

- **Motion sickness**: off by default everywhere until the look call; even then high only, with the
  Options checkbox. Amplitude kept small; no camera roll, no time-varying zoom.
- **Edge smear**: handled by the border fade; the static test pins it.
- **GLSL ES file-scope uniform** (bloomlinear's bug): `t` is a local; the static test pins that.
- **WebGPU WG5 bake failure**: a missing module falls back to the copy (no wobble, no black frame); the
  bake log and spec hash are the check. The edgeaa test's optional translate step (when the pinned shader
  tools are present) covers WGSL validity statically.
- **Surface crossing**: `isUnderwater` flips at the near plane; one frame of wobble starting is fine (U7
  "not proposed" waterline lens).
- **Multiplayer**: client-only rendering; no protocol, no peer effect. Sim peer runs headless with post off.
- **Rebake**: yes (omwfx and C++ are baked into openmw.data / the engine); no new assets, no licence issue
  (shader written here from scratch).

## Static test (`server/test/underwaterwobble.test.ts`, modelled on `edgeaa.test.ts`)

Skips when `openmw/`, `play/`, `wasm-build/` are absent (peer image rule). Checks:
1. `underwaterwobble.omwfx` exists, equals its fsroot copy, technique flags contain `hidden` and
   `disable_abovewater`, and `omw.simulationTime` is not read at file scope.
2. Amplitude constant <= 0.002 and a border fade term is present (regex on `smoothstep`).
3. `loadChain` body pushes the wobble before edgeaa (index order in the function body), both guarded by
   their settings; `setUnderwaterWobble` exists and calls `dirtyTechniques`.
4. `settings-default.cfg` has `underwater wobble = false`.
5. Page: run the settings block with `withPageFns` for `?uwwobble=1` (writes true), `?uwwobble=0` (false),
   and no flag (writes nothing) on each tier, before the look call. (After a yes: high writes true, low/mid
   nothing.)
6. `omwfxSources()` includes the technique (the WGSL bake sees it); translate with the pinned tools when
   present, else skip.
Each must fail on today's tree.

## Proof after a bake (scenario, not part of this ticket's code)

Extend the U-series pose list (`underwater-view-diving.md` step 7): Seyda Neen harbour dive, two frames
200 ms apart with `?uwwobble=1` must differ (mean abs diff > 0) while two frames with `?uwwobble=0` at a
frozen camera do not; a dry frame with `?uwwobble=1` matches the dry frame without it (mask works); the
frame time delta under water on WebGL2 and WebGPU is logged. Both renderers.

## Order

After the yes: steps 1-6 and the test in one commit (`CL (OT3-1359): ...`), one bake, the scenario frames on
the contact sheet for the maintainer. Without a yes: nothing ships; this file stays as the plan.
