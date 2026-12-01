# Post-processing: tone mapping, HDR, bloom and colour grading

Area: post-processing (and lighting). Tickets: OT3-918 (bloomlinear compiles), OT3-252 (WG10),
OT3-962 (opaque depth on the web). Priority: **P2** (a gentle tone curve), **P3** (bloom on by
default, eye adaptation).

## Current state

- **Chain:** `[Post Processing] enabled = true`, `chain = adjustments` (`play/index.html`). The
  shipped techniques (`fsroot/resources/vfs/shaders/`): `adjustments.omwfx` (contrast and gamma),
  `bloomlinear.omwfx` (bloom with sky factor, threshold, radius; compiles on GLSL ES 3.00 since
  OT3-918), `debug.omwfx`, `internal_distortion.omwfx`. These are upstream OpenMW 0.52's built-ins;
  upstream ships no SSAO, no tone mapper beyond these.
- **The scene is LDR:** `Tex_Scene` is `GL_RGBA8` on the web
  (`openmw/apps/openmw/mwrender/postprocessor.cpp:625-630`), the same 8-bit range as upstream's
  default. The "HDR" of OpenMW's framework is eye adaptation (`LuminanceCalculator`, a technique with
  `hdr = true`), computed from that LDR scene; the web gates its float targets, and WebGPU does not
  record the luminance pass yet (`docs/WEBGPU.md` WG10 "Not on WebGPU yet").
- **Bloom:** off by default; the A/B `?ppchain=bloomlinear,adjustments` exists (s990, OT3-918).
- The browser facts: `EXT_color_buffer_float` is on 99.99% of Windows WebGL2 (91% overall), 16-bit
  float textures filter in core WebGL2, `rgba16float` is core in WebGPU (web3dsurvey, 2026-12-01).
  So an `RGBA16F` scene target is possible on desktop.

## Improvement 1 (P2): a gentle filmic curve in `adjustments`

Morrowind's lighting is authored for 0..1 with clamped lights; the web runs `clamp lighting =
false`, so bright lamp pools and the sun on light stone clip to white (visible on the Balmora roofs
in `~/opentes3-work/logs/wg-1d7e11cf-evidence/s989/balmora/webgl2-rooftops.png`). A shoulder-only
curve (linear below ~0.6, a soft roll-off above, e.g. a Reinhard-style shoulder on luminance)
keeps the vanilla mid-tones untouched and stops the clipping; paired with a lower interior floor
(`lighting-ambient-interiors-night.md`) it gives interiors contrast without crushing.

Real gain needs headroom above 1.0: render the scene to **`RGBA16F`** (doubling the scene target,
~16 MB at 1080p) on clients with `EXT_color_buffer_float`, keep `RGBA8` elsewhere. Without the
float target the curve still helps a little (it compresses 0.8-1.0) but cannot recover clipped
values.

**Cost:** curve only: 1 day + s990 A/B. Float scene: 3-5 days (the target format, every pass that
reads it, WebGPU WG10 mirror). Frame time: a few ALU per pixel; float target +bandwidth on iGPUs
(~0.2-0.5 ms at 1080p). **Risk:** look (maintainer's call); browser: float targets must fall back
cleanly (iOS/older Macs lack the extension); multiplayer none. **Needs:** engine rebake (omwfx in
`openmw.data`; C++ for the float target). **Licence:** none (our own shader).

## Night posterization: half the dark levels are missing (P1, added 2026-12-01, second agent)

**Evidence.** A histogram of the green channel of the s992 night stills (88b3e8a1, 23:00 Clear,
`~/opentes3-work/logs/s992early-88b3e8a1-evidence/webgpu-walk/`, scene area only, HUD cut off)
counts **zero** pixels at output levels 1, 2, 5, 7, 9, 12, 15, 18 and 22, against 8,000-62,000 at
each neighbouring level (`webgl2-region-south.png`: 3: 8694, 4: 19582, 5: 0, 6: 19865, 7: 0,
8: 19711, 9: 0 ...; `webgl2-balmora-street.png` the same gaps). The cause is the order of
operations: the scene is written to `Tex_Scene` `RGBA8` (8-bit, display-referred), and
`adjustments.omwfx` then applies `pow(rgb, 1/uGamma)` with the web's `gamma = 1.2`. The curve is
steeper than 1 in the dark end, so scene levels 0, 1, 2, 3, 4 map to 0, 3, 4, 6, 8: each scene step
becomes a 1.5-3 level step on screen, and the darkest non-black value is 3.

**What a player sees.** Night scenes, interiors' corners and shadows are drawn with roughly half the
tonal steps of the day: smooth gradients (a lamp's falloff on a wall, the moonlight across a
hill) break into contours, and the contours slide across surfaces as the camera turns or the light
moves. That sliding is a plausible part of the maintainer's "strange dark to light" at night
(`lighting-dark-to-light-s1280.md` run D isolates it with `&gamma=1`).

**Fixes, cheapest first:**
1. **Dither at the scene write** (P1, S): add a +-0.5/255 ordered or blue-noise offset to the final
   colour in the scene fragment shaders (`objects.frag`, `terrain.frag`, `groundcover.frag`,
   `water.frag`, the sky) before it is quantized to 8 bits. The gamma pass then spreads noise
   instead of steps, and the contours vanish into grain below what the eye picks out. One line per
   shader through a shared include; no memory, a few ALU. Both renderers via the WG5 bake.
2. **`RGBA16F` scene target where `EXT_color_buffer_float` exists** (P1/P2, M): the levels survive
   the gamma pass exactly, and the same target gives the tone curve (Improvement 1) its headroom.
   +8 MB at 1080p, a little bandwidth on iGPUs, a fallback to `RGBA8` plus dither where missing.
3. **Fold the gamma into the scene shaders** (P3): exact, but it changes what every post technique
   reads; not worth it next to 1 and 2.

**Cost:** dither 1 day plus an s1280 night A/B; float target 3-5 days. **Risk:** dither adds faint
grain (invisible at +-0.5 LSB on most panels); float targets need the fallback. Multiplayer none.
**Needs:** engine rebake. **Licence:** none.

## Improvement 2 (P3): bloom, subtle, high tier only

`bloomlinear` with a high threshold and low strength makes lamps, the sun and magic glow without the
2010s haze. It is ~4-6 passes at reduced resolution (~0.5-1 ms GPU on an iGPU). Offer it on the high
tier after an s990 A/B (OT3-918 already proved it compiles; judge the look at dusk and in a lit
interior). Risk: easily overdone, "not Morrowind" if strong.

## Improvement 3 (P3): eye adaptation

Upstream's luminance path gives auto exposure between bright exteriors and dark interiors. It fights
Morrowind's authored darkness (a dark cave becomes grey) and needs the float/luminance targets on
both renderers. Not recommended before the curve and the night ambient are settled.

## Colour grading

A LUT pass (a 32^3 3D LUT as a 1024x32 2D strip) costs one texture fetch and would allow per-region
moods (Ashlands warmer, Bitter Coast greener). It changes the look beyond vanilla; list it, do not
push it. Effort 2 days if wanted.

## How-to

Order: dither (P1) -> float scene target (P1/P2) -> shoulder curve (P2) -> bloom on high (P3) ->
eye adaptation and grading (P3, only if wanted). Scene shader edits go into both trees
(`openmw/files/shaders/...` and `fsroot/resources/shaders/...`), technique edits into both
`openmw/files/data/shaders/*.omwfx` and `fsroot/resources/vfs/shaders/*.omwfx` (the copies baked
into `openmw.data`; `server/test/omwfxreserved.test.ts` scans all four dirs for GLSL ES reserved
words such as `sample`, `filter`, `input`). A new setting goes into `settings-default.cfg` and its
`categories/*.hpp`, or `webgfxsettings.test.ts` fails. Each gets a `WASM_ADAPTATIONS.md` line.

A shared harness helper first: `levelGaps(img, {top: 0.78, from: 1, to: 30})` in
`wasm-build/image-diff.mjs`: the output levels of the green channel with zero pixels in the scene
area (the night evidence above: 1, 2, 5, 7, 9, 12, 15, 18, 22). Pinned by a case in
`server/test/blackland.test.ts` (or a new `levelgaps.test.ts`) on a synthetic posterized image.

### 1. Dither at the scene write (P1)

1. New include `lib/util/dither.glsl` (both trees; add it to `SHADER_FILES` in
   `openmw/files/shaders/CMakeLists.txt` beside `lib/util/distortion.glsl`, :19): `omw_dither(p)`
   = (interleaved gradient noise of `gl_FragCoord.xy` - 0.5) / 255, a vec3 offset of at most half an
   8-bit step.
2. Call it on the final colour, after fog and before `applyShadowDebugOverlay()`, under
   `#if @sceneDither`: `objects.frag` (after :259), `terrain.frag` (after :111), `groundcover.frag`
   (after :95), `water.frag` (after :278), `sky.frag`, `bs/default.frag`. Not in additive or
   alpha-blended passes' alpha.
3. Define `sceneDither` in `renderingmanager.cpp:244-252` from `[Shaders] web scene dither`
   (default true once the A/B passes; forced "0" when the float scene of step 2 is active) and
   `{ "sceneDither", "0" }` in `getDefaultDefines` (`shadermanager.cpp:1208`). Page `?dither=0|1`.
4. WebGPU: `GLOBAL_DEFINES` in `wasm-build/webgpu/permutations.mjs` (:58) gets `sceneDither: '1'`
   to match the page; `bash wasm-build/webgpu/fetch-shader-tools.sh` (once), `node
   wasm-build/webgpu/permutations.mjs && node wasm-build/webgpu/wgsl-bake.mjs` (regenerates
   `wgsl/out`); the capture-hash fixture entries of every changed source are recomputed host
   expansions (as 87c2a84a did). `ci/capped.sh 4 -- npx tsx --test test/webgpu-wgsl.test.ts
   test/omwfxreserved.test.ts test/shadingpop.test.ts test/webgfxsettings.test.ts`.
5. Harness: s992 (night 23:00 Clear, both renderers): `levelGaps` on `webgl2-region-south.png`
   and `webgl2-balmora-street.png` and their WebGPU pair; s1280 `DRAWUP_HOURS=23
   DRAWUP_PLACES=seyda-street,balmora-street,balmora-mages` with and without `dither=0` (via the
   `DRAWUP_QUERY` knob of `lighting-dark-to-light-s1280.md`): the `pumping`/`flip` findings on
   walls and slopes during turn and walk; s989 parity unchanged (the noise is below its ssim floor).
- **Pass:** no empty level between 3 and 30 in the night stills; s1280's night findings on
  gradients drop; no grain visible at noon (s990 `ground` view, maintainer's eye).
- **Cost:** every tier: ~5 ALU per pixel, no memory, no download. Engine rebake + WG5 bake.

### 2. `RGBA16F` scene target (P1/P2)

1. `openmw/apps/openmw/mwrender/postprocessor.cpp` `PostProcessor::createObjectsForFrame`
   (:580), the web block at :624-636: when `[Post Processing] web float scene = true` and the
   context has `EXT_color_buffer_float` (the page enables it, `play/index.html` ~477; ask through
   `EM_ASM_INT` on `GLctx.getExtension`), `Tex_Scene` gets `GL_RGBA16F` / `GL_RGBA` /
   `GL_HALF_FLOAT`; otherwise `GL_RGBA8` as today. The MSAA intermediate (when `antialiasing > 1`)
   must use the same format (`GL_RGBA16F` renderbuffer). Log `[pp] scene target rgba16f|rgba8`.
2. Dither off when the float target is on (step 1, item 3).
3. WebGPU (WG10): `wasm-build/webgpu/wg_post.cpp` / `wgpu_scene.cpp` `postTexture`: map the
   format to `rgba16float` (core in WebGPU, no extension); host test in
   `wasm-build/webgpu/test/wg_post_test.cpp` for the format choice.
4. Page `?floatscene=0|1`; default on for the `nv`/`amd`/`intel-arc`/`apple-m` GPU tokens of
   `perf-low-tier-laptops.md`, off on iGPUs (bandwidth) where dither carries the night.
5. Harness: s989 `MEASURE_AB_QUERY=floatscene=1` (parity both renderers, frame p50, GPU memory);
   s992 night stills `levelGaps` = none from 1 to 30; s742 `MEASURE_TIER=high` (tab memory).
- **Cost:** +8 MB at 1080p, +16 MB at the 4 MP cap; ~0.2-0.5 ms of bandwidth on an iGPU; none on
  discrete. Engine rebake (C++).

### 3. Shoulder curve in `adjustments` (P2)

1. `adjustments.omwfx` (both copies): `uniform_float uWhite { default = 1.0; static = false; }`
   and `uShoulder { default = 0.6; }`; in `main`, before contrast and gamma, on luminance only:
   below `uShoulder` unchanged; above it, Reinhard on the excess, scaled so `uWhite` maps to 1.0
   (identity when `uWhite` = 1.0, so RGBA8 clients see no change).
2. `PostProcessor::update` (`postprocessor.cpp:520-538`, the web block that sets `uGamma`): also
   `setUniform(technique, "uWhite", floatScene ? Settings value : 1.0)`; setting
   `[Post Processing] web white point = 2.0`, page `?white=F`.
3. WebGPU: the omwfx passes are re-assembled and baked by `permutations.mjs` / `wgsl-bake.mjs`
   (7 passes today): rerun the bake; `webgpu-wgsl.test.ts` checks the pass still translates.
4. Harness: s990 new `TICKETS` entry (`SETTING_OF`: `floatscene`, `white`), views `ground`,
   `street`, `hill-coast` at noon and `MEASURE_LOOK_HOUR=19`; s989 view Balmora rooftops
   (`MEASURE_SCENES=Balmora`) for the clipped roofs; s1280 interiors (`balmora-mages`,
   `vivec-waistworks`) for lamp pools.
- **Pass:** no clipped white on the Balmora roofs (count of pixels at 255 in the scene area falls),
  mid-tones unchanged (s990 ssim of the region below 0.6 luminance ~1), maintainer's look call.
- **Cost:** a few ALU per pixel, every tier; real effect only with step 2. Engine rebake (omwfx
  in `openmw.data`; C++ for the uniform).

### 4. Bloom on high (P3)

`play/index.html` `[Post Processing]` chain (~3278): `bloomlinear,adjustments` when `__tier ===
'high'` and `?ppchain=` is absent; lower `uStrength` and raise `uThreshold` defaults in
`bloomlinear.omwfx` (both copies) after the A/B. Test: s990's OT3-918 entry at noon, at
`MEASURE_LOOK_HOUR=19` and an interior view; s989 `MEASURE_AB_QUERY=ppchain=bloomlinear,adjustments`
(WebGPU's WG10 runs the passes). Cost: ~0.5-1 ms on an iGPU (high only), ~4 MB of half-size
targets at 1080p; page change only if the defaults stay, engine rebake if the omwfx changes.

### 5. Eye adaptation and grading (P3)

Eye adaptation: a technique with `hdr = true` turns on `mHDR` (`postprocessor.cpp:754-777`) and
the `LuminanceCalculator`; it needs step 2 and the luminance pass on WebGPU (WG10 "not on WebGPU
yet"). Do not start before the night ambient (`lighting-ambient-interiors-night.md`) and step 3 are
settled. Grading: a new `grading.omwfx` sampling a 1024x32 LUT strip (`sampler_2d` with a
`source` texture shipped in `openmw.data`), appended to the chain after `adjustments`; per-region
moods need a uniform driven by the region (an engine `setUniform` like `uGamma`). Cost: one fetch
per pixel, 128 KB per LUT. Both are look changes for the maintainer to ask for.
