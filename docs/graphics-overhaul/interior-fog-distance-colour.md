# Interior fog: the web shows a quarter of the original murk, and the brightness floor turned hazy rooms dark-fogged

Area: realism track R3 (fog) and the interiors (`lighting-interior-quality.md`, `windows-daylight-night-glow.md` W3).
Priority: **P1** for F1 and F2 (settings and a few lines, they bring back the art's own mood), P2 for F3 and F4.
Related tickets: OT3-1117 (interior brightness floor with the tone curve), OT3-1110 (HDR and the filmic curve),
OT3-1115 (height fog and god rays), OT3-1113 (night ambient). Researched 2026-12-01 (eighth standing agent) from the
fog code, the page's settings and a read-only scan of every interior cell's `AMBI` record and reference positions in
the three ESMs (scratchpad reader; nothing in the repo).

## Today (code read)

- The page turns on distant fog (`play/index.html:3100-3109`, `use distant fog = true`) for the land vista, and leaves
  the interior fog settings at their defaults: `distant interior fog start = 0`, `distant interior fog end = 16384`
  (`files/settings-default.cfg:145-147`).
- With distant fog on, an interior's fog is `start = 16384 * (1 - d)`, `end = 16384`, with the cell's density `d`
  clamped to at least 0.2 (`apps/openmw/mwrender/fogmanager.cpp`, `configure(viewDistance, cell)`). The fog is linear
  and radial (`files/shaders/compatibility/fog.glsl:7-23`; `radial fog = true` on the page).
- Without distant fog (the classic path, which follows the original engine) it is `start = viewDistance * (1 - d)`,
  `end = viewDistance`, and OpenMW's default view distance is 7168. **The web's interior fog therefore reaches
  2.3 times farther than the original's** at every density.
- The page raises dark interiors to an ambient luminance of 0.25 (`minimum interior brightness = 0.25`,
  `play/index.html:3225`; `renderingmanager.cpp:551-580` scales the ambient colour up). **The fog colour is not
  scaled with it.**

## Measured: 1,316 interiors

Every interior cell with an `AMBI` record and at least five placed statics, doors, lights, containers or activators
(quasi-exteriors left out). Distances from the median reference position: "sight" is twice the 75th-percentile
radius (a typical look across the room), "far wall" twice the 95th.

| | value |
|---|---|
| density | 1.0 in 580 cells, 0.5-0.8 in 664 (almost all 0.75), above 1 in 39, under 0.5 in 8 |
| room size (sight) p25 / p50 / p75 / p90 | 803 / 1678 / 3555 / 5231 units; far wall p50 2406, p90 7347 |
| fog at the far wall, p50 / p75 / p90 | **web 0.05 / 0.29 / 0.44**; original 0.21 / 0.68 / 1.0 |
| fog at a typical sight line, p75 / p90 | web 0.21 / 0.32; original 0.49 / 0.72 |
| cells with at least 10% fog at the far wall | web 574; original 782 |
| ambient raised by the 0.25 floor | **1,091 of 1,316** |
| fog colour brighter than the ambient (a haze) | original 658; **after the floor 55** |
| fog colour luma p10 / p50 / p90 (sRGB) | 11 / 36 / 52; 117 cells under 10 (black fog) |

The places the harness films (s1280's interior anchors, marked *) and a few others:

| cell | ambient | fog colour | density | far wall | fog there: web | original |
|---|---|---|---|---|---|---|
| Vivec, Foreign Quarter Upper Waistworks * | (29, 23, 20) | (60, 41, 30) | 0.75 | 4018 | 0 | **0.41** |
| Vivec, Hlaalu Waistworks | (55, 50, 45) | (45, 34, 23) | 0.75 | 4977 | 0.07 | **0.59** |
| Balmora, Guild of Mages * | (56, 67, 73) | (32, 46, 57) | 0.75 | 2208 | 0 | 0.08 |
| Arkngthand, Hall of Centrifuge * | (10, 10, 15) | (21, 26, 24) | 1.0 | 5988 | 0.37 | **0.84** |
| Ald-ruhn, Guild of Fighters | (65, 60, 60) | (57, 15, 15) | 0.75 | 2875 | 0 | 0.20 |
| Vivec, Foreign Quarter Plaza | (74, 57, 40) | (66, 50, 34) | 0.25 | 3161 | 0 | 0 |

Readings:

1. **The caves, tombs and ruins lost their depth.** In the original, a tenth of the interiors fog their far end
   completely (Abernanit, Ashinabi, Arkngthand's Deep Ore Passage, Akulakhan's Chamber in its red); on the web the same
   ends sit at 45-79%. s1280's Upper Waistworks shows no fog at its far wall instead of 41%, the Hlaalu Waistworks 7%
   instead of 59%.
2. **The floor broke the fog's relation to the room.** The artists made half the interiors hazy (fog brighter than
   the ambient: dust, smoke, a lit mist); the floor lifted the walls to 0.25 and left the fog at its median luma of
   0.14, so in all but 55 cells the fog now *darkens* what it covers. Bringing the original distances back alone would
   turn those 600 hazy rooms murky-dark, which is not their look either; F1 needs F2.
3. **Interior far walls lie well inside every tier's view distance** (100 cells have a far wall past 8192, the low
   tier's), so the fog end, not the far clip, is what ends the view indoors.

## Proposal

**F1. The original interior fog distances.** `distant interior fog start = 0`, `distant interior fog end = 7168`
on the page. With distant fog on, `start = 7168 * (1 - d)` and `end = 7168`: exactly the classic formula at OpenMW's
default view distance, for every density, on every tier. Two settings lines, no rebake.

**F2. The fog colour follows the ambient floor.** In `configureAmbient`, keep the factor the floor applied
(`k = minimumAmbientLuminance / relativeLuminance`, 1 when nothing was raised) and multiply the interior fog colour by
`min(k, 3)` in `FogManager::configure(viewDistance, cell)`. The 658 hazy rooms stay hazy, the 117 black-fog caves
stay black (0 times anything), and the ratio the artists set between the room and its air comes back. When OT3-1117
lowers the floor under the tone curve, F2 follows automatically. The Upper Waistworks is the example: a haze
(fog (60, 41, 30) over an ambient of (29, 23, 20)), the floor raises the ambient 2.7x, and F2 raises the fog with it,
so its far hall turns a warm dusty amber rather than a darker brown.

**F3. Window shafts take the cell's air** (for `windows-daylight-night-glow.md` W3). The shaft's colour is the
daylight through the pane times the fog colour's chroma, `daylight * fog / max(max(fog.r, fog.g), max(fog.b, 0.02))`,
and its strength `0.15 + 0.6 * min(d, 1)`: the Vivec plazas (density 0.25) get faint shafts, Ald-ruhn's 0.75 halls
dusty ones, and a black-fog cell gets no shaft at all (no lit air). The shaft is also fogged like any surface, so a
far window's shaft fades into the room's own murk.

**F4. Lamps glow in the fog (high tier, interiors with d >= 0.75).** The single-scattering integral of a point light
in a uniform medium along the view ray has a closed form: with `t_c` the ray parameter closest to the light and `h`
the light's distance from the ray, `scatter = I * sigma / h * (atan((t_pixel - t_c) / h) + atan(t_c / h))`
(Sun, Ramamoorthi et al. 2005, the "airlight" term without the extinction). It costs one `atan` pair per light per
pixel, inside the loop `objects.frag` already runs over the object's lights; `sigma = 0.35 * d / 7168`, faded to zero
at the light's radius. A lantern in Arkngthand shows the dusty halo the fog implies; the Mages' Guild (0.75, a small
room) shows a faint one; plazas and density 0.25 show none.

Not proposed: exponential interior fog. The linear ramp with F1's start is the original's, and the s1280 frames can
judge whether its start line shows before anyone changes the curve.

## How-to

1. **F1:** `play/index.html`, in the `use distant fog = true` branch (:3101-3109), add
   `'distant interior fog start = 0\n' + 'distant interior fog end = 7168\n'`, behind `?intfog=0` (QA: drop the two lines)
   for the A/B. Add the expectation to `server/test/webgfxsettings.test.ts` beside the `use distant fog` checks (:99,
   :224). No rebake: the page is served as is.
2. **F2:** `apps/openmw/mwrender/renderingmanager.cpp` `configureAmbient` (:551): keep `k` in a member
   (`mInteriorAmbientBoost`, 1 for exteriors, quasi-exteriors and black ambients); `configureFog(const MWWorld::Cell&)`
   (:740) passes it to `FogManager::configure`, which multiplies `color.rgb` by `std::min(k, 3.f)` for interiors only.
   The call order already fits: `MWWorld::Scene` sets the ambient while loading the cell (`scene.cpp:748`) and the
   fog after the player is placed (:1434). A host gtest of the factor (a black ambient keeps the fog; a dark ambient raises it at most
   3x; an exterior is untouched).
3. **F3:** where W3 is built (`windows-daylight-night-glow.md`'s how-to), read the cell's fog colour and density from
   `MWWorld::Cell::getMood()` when the shaft geometry is made, and set them as the shaft's uniforms.
4. **F4:** `files/shaders/lib/core/lighting_fragment_impl.glsl` (`doLighting`'s per-light loop) under `#if @fogScatter`
   (a new define, on only on the high tier); the density and fog colour as uniforms on the scene root, set in
   `configureFog`; `0` outdoors so exteriors pay nothing but the branch. WebGPU: the same term in the translated loop
   (`wasm-build/webgpu/`, `permutations.mjs` for the define).
5. **Settings:** F1 on every tier (it is the original); F2 always with F1; F3 with W3; F4 `[Shaders] fog scatter`,
   page `true` on high, `?fogscatter=0` for the A/B.
6. **Test:** s1280's interior anchors (`vivec-waistworks`, `balmora-mages`, `arkngthand`; `DRAWUP_INTERIORS=all` for
   every hour block) with `?intfog=0` against the default, the turn sequence for the fog start line. **Pass:** the
   Upper Waistworks' far hall visibly fogged toward amber (mean luma of the far quarter of the still moves toward the fog colour by
   at least 30% of the gap), the Mages' Guild nearly unchanged, Arkngthand's far end fogged to its grey-green; and with
   F2, a hazy room's far wall lighter than its near wall, not darker. F4 on the high tier only: halos round the
   lanterns in Arkngthand, none in the plazas.

**Cost per tier.** F1 and F2: nothing on any tier (two settings lines; a multiply at cell load). F3: within W3's own
cost. F4: high only, about 12 ALU per light per pixel in interiors with d >= 0.75 (8 lights: about 0.15 ms at 1080p
on a mid discrete GPU); off on low and mid. Download: none. Licences: settings and formulas only (the airlight
integral is published). **Needs:** F1 none (the page); F2 and F4 an engine rebake; no peer rebuild.
