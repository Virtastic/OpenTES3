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
