# Water: sky-only reflections, refraction, the shore and rain

Area: water. Tickets: OT3-957 (reflection detail A/B, decided: keep sky only), OT3-1014 (refraction
clip and shore depth), OT3-1016 (reflection clip plane), OT3-1012 (WebGPU depth binding), OT3-250
(WG8). Priority: **P2** (a cheap near-shore reflection), **P3** (screen-space reflections).

## Current state

- `[Water] shader = true`, `refraction = true`, `reflection detail = 0` (sky only),
  `rtt size` 512/1024/1024 by tier, `rain ripple detail = 2`, `small feature culling pixel size =
  30` (`play/index.html` `[Water]`).
- **Why sky only:** the page comment says reflecting the dark near-shore bank gave "an ugly dark
  band at the waterline"; OT3-957 (s990, 2026-11-28) measured refldetail 2/3 at +2.5-5 ms p50 on the
  bay and shore views for "a few posts in a small strip of water" and kept 0. Since then OT3-1016
  found the reflection's clip plane was in the wrong frame (it kept the geometry *under* the water and
  dropped what is above), fixed unbaked: so the 2026-11-28 A/B judged a broken reflection.
- **Shore:** before OT3-1014 the refraction depth sampled `LINEAR` and read "far" everywhere, so the
  water never found a shore (no shore fade, full depth tint in the shallows). Now `NEAREST`, fixed.
- **Look** (`~/opentes3-work/logs/wg-1d7e11cf-evidence/s989/seyda-neen/webgl2-coast.png`, noon):
  the bay is a uniform blue-grey sheet with normal-map ripples; trees and the far shore are not
  reflected; the shallows meet the bank with a hard edge (this still predates OT3-1014).
- **Reflection aliasing:** the reflection target is single-sample (`WASM_ADAPTATIONS.md` section 7);
  `water.frag` blurs the reflection sample ~3 texels on the web.

## Improvement 1 (P1 to re-measure, P2 to change): re-run OT3-957 on a bake with OT3-1016

The reflection that was judged was clipped wrong. Re-run s990's water views
(`MEASURE_LOOK_TICKETS=957`) on a bake carrying OT3-1016 and OT3-1014, at noon and dusk. If the
dark band is gone, propose `reflection detail = 2` (terrain + statics) on high with a **reduced
reflection view distance** (the reflection camera can cull at 2-4k units; distant land is in the
sky blend anyway), which is most of the cost. Expected: +1.5-3 ms CPU (a second scene cull/draw of
statics), less than the measured +2.5-5 because of the shorter distance.
**Cost:** the A/B is one harness run; the reflection distance is a small engine setting (1-2 days).
**Risk:** CPU-bound clients pay; keep low/mid at 0. Multiplayer: none (puppets are actors, refl 3+).
**Needs:** engine rebake for the distance cap; the A/B needs none beyond the current bake.

## Improvement 2 (P2): shore and depth look

With depth fixed, tune what the shallows do: a short foam/fade band from the refraction depth, the
depth tint curve. Upstream 0.52's `water.frag` already has the shore fade; check it is active on the
web after OT3-1014 (s1001 dock/interior views), then adjust only if it is still hard-edged. 1-2 days.

## Improvement 3 (P3): screen-space reflections

SSR in the post chain (depth + colour, no normals needed for flat water) would reflect the near
shore and buildings at the cost of one ray-march pass (~1-2 ms GPU at half res), with the sky
reflection as the fallback where rays miss. It avoids the second scene draw (CPU) entirely, which
suits a CPU-bound engine. Only for water (the water mask from the water's depth). 1-2 weeks; both
renderers via the omwfx path. Not Morrowind-vanilla, but MGE XE players know reflective water.

## Rain and weather on water

`rain ripple detail = 2` (the fragment ping-pong ripples; WebGPU has compute-free equivalents in
WG8). Nothing to change.

## How-to

### H1 (Improvement 1): re-run the A/B, then cap the reflection distance

**Step 1: the A/B, with no code.** On any bake whose head contains `ae8be414` (OT3-1016) and
`b64cd039` (OT3-1014), run:
- `MEASURE_ON=1 SCENARIOS="s990" MEASURE_LOOK_TICKETS=957` at noon (the default
  `MEASURE_LOOK_HOUR=12`);
- the same again with `MEASURE_LOOK_HOUR=19`.

Read the `coast`, `bay` and `shore` shots of high-base, high-refl2, high-refl3, mid-base and
mid-refl2, and each shot's frame p50 against its baseline.

**Pass** (go ahead with step 2): no dark band at the waterline in refl2, the docks and the prison
ship reflected, and refl2 at most +3 ms p50 on high. **Fail:** the band is still there. Then keep 0
and look at the reflection's clip fudge first (`water.cpp:132-164`, `webShaderClipPlane`).

**Step 2: the distance cap.**

Files:
- `apps/openmw/mwrender/water.cpp`. In `Reflection::setDefaults` (`:399-428`), add a cull callback
  on the reflection camera that installs a copy of the projection with its far plane at
  `[Water] web reflection distance`, and turns on
  `setCullingMode(getCullingMode() | osg::CullSettings::FAR_PLANE_CULLING)`.
  Terrain and statics past the cap are then culled before they are drawn. `calcNodeMask` (`:463-479`)
  is unchanged. The water's own `small feature culling pixel size = 30` already applies (`:402`).
- **Check the sky.** The sky has its own camera (`sky.cpp:223`) and must still fill the reflection
  past the cap. If the far clip cuts the dome, apply the cap to the cull only (a cull-time
  projection) and not to the draw.
- **Setting.** Add `SettingValue<float> mWebReflectionDistance{ mIndex, "Water", "web reflection distance" }`
  to `components/settings/categories/water.hpp` and to `files/settings-default.cfg` `[Water]`
  (`:689`; default 0 = off).
- **The page (`play/index.html`).**
  - TIER (`:2982`) gets `refl: '0'` on low and mid and `refl: '2'` on high, plus `reflDist: '3072'`.
  - The `[Water]` block (`:3066`) writes `reflection detail = ?refldetail || TIER.refl` and
    `web reflection distance = ?refldist || TIER.reflDist`.
- **s990.** In `look-ab.mjs`, add `SETTING_OF.refldist = ['Water', 'web reflection distance', String]`,
  and to the OT3-957 ticket add high-refl2-d3072 and high-refl2-d2048.
- **WebGPU.** The reflection is a GL camera the recorder already draws (WG8, s1001). The cap is CPU
  culling, so there is no WGSL change.

Tests:
- `webgfxsettings.test.ts`: each tier's values, and the new key is real (`:280`).
- `lookab.test.ts`: the new variants.

Harness:
- s990 `MEASURE_LOOK_TICKETS=957`.
- s1001 `HARNESS_RENDERER=both` (views bay, shore, dock, cabin): no clip errors, the ship's
  reflection, the interior water unchanged.
- s989 `MEASURE_AB_QUERY=refldetail=2&refldist=3072` against base on Seyda Neen `coast`/`shore`
  and Vivec `water`.

**Pass:** high is +2 ms p50 or less on the Arc, nothing changes on low or mid, and there is no
dark band.

**Cost:** low and mid 0. High +1.5-3 ms CPU (a second cull and draw of statics within 3k units);
no memory (the RTT exists already); no download. **Needs:** an engine rebake (C++ and settings). No
WG5 regen, no peer, no server data.

### H2 (Improvement 2, P2): the shore

1. **Check first.** Shoot s1001's `bay`, `shore` and `dock` views on both renderers on a bake with
   OT3-1014 (`server/test/webgl2-water-shore.test.ts` pins its NEAREST fix). The upstream shore fade
   is `shoreOffset` (`water.frag:262-267`, both trees). It is gated by `@waterRefraction &&
   @wobblyShores`, and `[Water] wobbly shores = true` by default (`settings-default.cfg:717`).
2. **Only if the shallows are still hard-edged:**
   - Add a short foam/fade band from `verticalWaterDepth`, `smoothstep(0, 24, verticalWaterDepth)`,
     modulated by `normal2` so it moves, under a new define `@webShoreFoam`.
   - Retune `DEPTH_FADE` (`:15`) and `VISIBILITY` (`:13`) only with an A/B.
   - Add the define to the water programs in `permutations.mjs:230-231`, then regenerate WG5.
   - Page key `?shorefoam=0`.
3. **Judge** on s1001 `dock`/`shore`, and on s1280 `seyda-docks` at noon and dusk.

**Cost:** a few ALU per water pixel, about 0 on every tier. **Needs:** an engine rebake and a WG5
regen.

### H3 (Improvement 3, P3): screen-space reflections

1. Write `ssr_water.omwfx` (both omwfx trees, H1 of `renderer-webgpu-webgl2.md`), half resolution,
   with the sky reflection as the fallback where a ray misses.
2. **The open design question is the water mask.** The web post chain has colour and depth but no
   normals (`glDisablei` is nulled, `postprocessor.cpp:230`) and no material ID. Options:
   - `water.frag` writes a marker in the scene colour's alpha, which `omw_GetLastShader` reads;
   - the water depth's own range.
   Settle this before writing the pass.
3. Tiers: mid and high only, through the TIER chain the AA pass also extends.

**Cost:** +1-2 ms GPU at half resolution and one RGBA16F or RGBA8 target at half size (about 4-8 MB
at 1080p). **Needs:** an engine rebake and a WG5 regen. Look call: the maintainer.
