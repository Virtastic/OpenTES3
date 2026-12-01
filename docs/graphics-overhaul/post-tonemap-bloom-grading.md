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
