# Shadows: a 7-15 m reach, hard edges and the "dark to light" line

Area: shadows. Tickets: OT3-1042 (the fade line, fixed in 87c2a84a, unbaked), OT3-1048 (longer
reach with blended cascades, Backlog), OT3-985 (object shadows on mid/high), OT3-251 (WG9 shadows on
WebGPU). Priority: **P1** (reach: towns lose their shadows 15 m away), **P2** (soft edges),
**P2** (night/moon shadow check).

## Current state

- **One cascade.** `play/index.html` writes `number of shadow maps = 1`, `shadow map resolution`
  2048/4096/8192 and `maximum shadow map distance` 512/768/1024 units (7.3/11/14.6 m) for
  low/mid/high, `shadow fade start = 0.6` (87c2a84a), actor + player + terrain shadows on every tier,
  object shadows on mid/high (OT3-985). The comments record why: three PSSM cascades "swam" at their
  split boundaries (2026-07), so the web went to one map, and the distance was halved twice because
  2048 units looked blocky outdoors.
- **Stabilisation** (`openmw/components/sceneutil/mwshadowtechnique.cpp`, `__EMSCRIPTEN__` blocks
  ~1243 and ~1908): a world-up light basis (upstream's view-derived basis spins with the yaw) and
  texel snapping, a per-view grow-only latch so the water/local-map passes do not refit the main
  view's map. s993 (OT3-985) measured no extra swim with object shadows.
- **Filtering:** the shadow map is `DEPTH_COMPONENT32F` with comparison and `LINEAR` filters
  (`mwshadowtechnique.cpp:567-572`), sampled once with `shadow2DProj`
  (`shadows_fragment.glsl:39`): the GPU's 2x2 bilinear PCF, so a one-texel soft edge only. With
  ~2048 units of map width on 8192 texels (high) a texel is ~0.25 units, so edges are hard and crisp
  near the player; on low (2048 texels for ~1024 units) ~0.5 units.
- **Memory:** 8192^2 x 4 bytes = 256 MB on high, 64 MB mid, 16 MB low (the page's own comment: the
  16384 map was ~1 GB). On the WebGPU dual engine the hidden GL context used to allocate it a second
  time (OT3-920, fixed unbaked).
- **The maintainer's "dark to light shadowing" (OT3-1032):** two root causes were found from the
  code: the fade used view depth, not distance, so turning in place moved the fade line (fixed in
  87c2a84a, radial distance, fade over the last 40%), and the light pops (`lighting-light-limits.md`).
  Neither is baked yet; s1280 is the scenario that will show whether anything is left.
- **Evidence from screenshots:** the s992 night walk
  (`~/opentes3-work/logs/s992early-88b3e8a1-evidence/webgpu-walk/webgl2-region-south.png`, WebGL2,
  cell -2,-7 at night) shows a ~20 px wide black band with stair-stepped edges across a rock face on
  the left. It reads like a shadow cast by a low light (the night sky's directional light) onto a
  surface nearly parallel to it, where one shadow texel stretches over many pixels. Analysed in
  `shadows-night-light-and-band.md`: the steps are shadow texels, but the band is darker than a
  shadow alone explains; s1280 runs A/B at that pose settle it.

## Improvement 1 (P1): reach -- two cascades with a blend band (OT3-1048)

The swim that killed cascades in July was the *boundary* switching resolution while the camera moved.
Today's stabilisation (world-up basis, texel snap per cascade) removes the per-cascade swim; what is
left is the visible seam, which a **blend band** hides: in the last 10-15% of cascade 0, sample both
cascades and mix by distance (upstream OpenMW does not blend; this is a small change in
`shadows_fragment.glsl`, two `shadow2DProj` calls in the band only).

Proposed per tier: high 2 x 4096 covering 0-1024 and 1024-4096 units (14.6 m crisp + 58 m coarse),
mid 2 x 2048 over 0-768 and 768-3072, low unchanged. Memory: high 2 x 64 MB = 128 MB, half of
today's 256 MB, and a longer reach. Fade the far cascade over its last 30% (radial, as 87c2a84a).

**Cost:** 3-5 days (setting, the blend in the shader for both trees, the WG9 WebGPU mirror which
already handles an array of cascades, s993 swim + s990 look + s1280 on both renderers). Frame time:
one more shadow pass (another cull and draw of the casters: CPU, roughly +10-20% of the shadow
pass; object shadows in the far cascade could be limited to big casters by `object paging min size`
style culling). **Risk:** browser: memory down on high, CPU up; swim regressions are measurable with
s993. Multiplayer: none. **Needs:** engine rebake. **Licence:** none.

## Improvement 2 (P2): soft edges (PCF / PCSS-lite)

Replace the single tap with a 4-tap rotated-grid PCF (each tap already bilinear, so 16 effective
samples) in `shadows_fragment.glsl`: softer edges that read less "pasted on", and it hides the
stair-steps of grazing-angle texels (the night rock band). Optionally scale the kernel with distance
(wider far away) so the cascade blend is softer. Cost: 1-2 days; GPU +4 texture fetches per shaded
pixel within the shadow range (iGPU: ~0.3-0.8 ms at 1080p). Rebake: engine (and the WG5 bake).

## Improvement 3 (P2): night and moon light

**Answered 2026-12-01 in `shadows-night-light-and-band.md`:** the night light is the sun's own light on a second east-west orbit (the moons play no part), horizontal at 20:00 and 06:00 because the web matches the light to the hidden sun disc, and nothing fades its shadows; the rock band is analysed there. The first pass's text follows.

Check what directional light casts at night (the sun's light rotated to the moons in `weather.cpp` /
`sky.cpp`, its strength). If the night light is dim but still casts full-strength shadow *ratios*,
shadows at night are as dark as by day relative to the ambient, which is how a black band appears on
a moonlit rock. Upstream behaviour is to fade shadow strength with the sun's intensity; verify the
web does the same and, if not, scale `shadowing` by the night light's diffuse luminance. Cost: 1 day
to read and test with s1280 night. Rebake: engine.

## Improvement 4 (P3): interiors

`enable indoor shadows = true` (engine default) uses the interior's single directional light;
torches and candles cast no shadows (point-light shadows are not in OpenMW). Point-light shadows
(cube maps) are expensive and not Morrowind's look; leave them out.
