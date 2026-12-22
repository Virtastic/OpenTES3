# The sea glow: Bethesda's 2,135 water lights on the web (blue coast and blue water refs)

Pass 27 (2026-12-01). Notes only. Answers the underwater note's open question (do the cyan `blue coast ref` lights
take light-cut slots from shore lanterns?) and reads what the per-pixel, unclamped, 1.75x-reach lighting of the web
build does to them. Data: the three retail masters (every `LIGH` record and every placement, the `LAND` heights);
code: `components/sceneutil/lightutil.cpp`, `lightmanager.cpp`, `lightcut.hpp` (OT3-1071), `lightcontroller.cpp`,
`files/shaders/lib/light/util.glsl`, `play/index.html`. No frame exists of any of this.

Related: `underwater-view-diving.md` (U4 caustics, finding 4), `water-absorption-caustics-regions.md` (A3 caustics,
the region map), `fire-flames-candles-torches.md` (FL1, the same unclamped-light fault on flames),
`budget-realism-per-tier-combined.md`. Tickets: OT3-1071 (light cut), OT3-1117 (interior lights), OT3-1147
(water), OT3-1110 (tone curve).

## Why it matters

The water lights are the original's art direction for the sea: a slow cyan breathing on the floor of every bay and
grotto. They are also, by count, most of the exterior's lights. If the web makes them hotter, wider or more costly
than the original, every coast and sea cave changes look; if the realism track removes them, the sea loses its
Morrowind colour.

## Today (data and code read)

**1. They are the exterior's lighting, by count.** Of 3,043 exterior light placements, 2,312 (76%) have no model,
and **1,629 (53%) are `blue coast ref 1024`/`512`**: colour (0, 165, 200), radius 1,024 / 512, flag `0x100`
(PulseSlow). The rest of the model-less ones are the Bitter Coast's `bc mushroom 256/128` (332, cyan-blue,
Dynamic), `ghostgate glow` (207), `lava_light_*` (71), `blue ice ref 512` (28) and `blue water ref *` (13 outside).
Inside, the `blue water ref` family (128 to 768, (33, 190, 199), FlickerSlow `0x40`, including the
`256_ripple`/`512_ripple` variants) has 483 placements in sea caves and grottos. The family is 2,135 placements in
all. 1,567 of the 1,629 coast refs sit below the water surface (depth p50 364 units, about 5 m; p10 1,217), p50 174
units above the floor under them.

**2. On the web every one is an ordinary per-pixel point light.** `createLightSource` gives it the retail
attenuation (fallback `LightAttenuation_*`: linear only, `3 / radius`), so the light at distance d is `r / (3d)`;
`lightmanager.cpp` gives it a reach of `radius x 1.75` (`light radius multiplier`, settings-default), and `util.glsl`
fades it from 0.75 to 1.0 of that reach (`classic falloff = false`). The page sets `clamp lighting = false`, so the
sum of the lights is not clamped to 1. `lightcontroller.cpp` pulses PulseSlow between 0.25 and 1.0 of full
brightness, about one swing a second, each light from its own random phase.

**3. The floor under each light is brighter than the original could ever draw it.** The original lit vertices
(land vertices are 128 units apart) and clamped the vertex light to 0..1, so the floor showed at most its texture
tinted cyan. On the web, at the floor directly below the light, `r / (3 x height)` is **p50 1.95** (p10 1.32, p90
2.98); 97% of the lights exceed 1 at the top of the pulse and 74% at its mean (0.625); 47% exceed 2. So each light
leaves a hot spot on the floor (radius p50 165 units, about 2.4 m, where the light exceeds 1) that is brighter than
the floor texture, and blinks between 0.5x and 2x it once a second. Seen from above the water this is dimmed by the
water's depth fade; seen from under it (the underwater note: nothing past 35 m) it is the brightest thing in the sea.

**4. The cyan reaches farther onto dry land, but faintly.** With the 1.75x reach and per-pixel `N . L` (land
normals from the heights; a light below the water lights only the slopes that face it), the coast refs touch 75,962
dry land vertices, 18.5 cells' worth of land. The strong part is what the original had (light over 0.2: 1,220
vertices on the web, 1,073 with the original's reach and clamp); the faint part is new: over 0.05, 19,903 vertices
against the original's 6,184, over 0.1, 8,539 against 4,069. Most of it is wilderness coast; the towns with the most
(over 0.1) are Gnisis' river (146), Suran (94), Vivec and its Temple (160), Pelagiad (49). About 3,400 exterior
objects above the water are reached by a coast ref, 3,233 of them by nothing else (docks, shore rocks, walls): they
pulse cyan at night where nothing else lights them. The underwater note's "23% reach dry land" is this.

**5. The light cut: the queue's question, answered.** Modelled with OT3-1071's cut (`lightcut.hpp`: the gap from
the light to the bound over its reach, ties to the larger reach, so a coast ref inside a chunk beats every lamp
inside it) over every exterior terrain and paging chunk (whole, half and quarter cells; bound = the chunk's square
and its height range), with the page's `max lights = 32`:
- quarter-cell chunks (8,979 with any light): none overflow; half-cell (2,780): none; whole-cell (899): 4 overflow,
  and in 3 of them (Ebonheart (1, -13), 48 candidates; Sadrith Mora (17, 4), 39; the open sea at (12, 14), 33) a coast
  ref holds a slot a lamp lost, 6 lamps in all. Whole-cell chunks are only built far from the camera, where the
  lights fade (`maximum light distance` 8192, fade from 0.85), so **at 32 the coast refs never cost a shore lantern
  a slot that a player sees.**
- At `max lights = 16`: quarter-cell 0, half-cell 5 chunks (7 lamps lost to coast refs), whole-cell 25 (51 lamps).
  At 8 (`?maxlights=8`, or any future low-tier cut): quarter 6 (8 lamps), half 16 (22), whole 85 (189). So **a
  lower light budget on low must cut the water lights first**, or the tie rule hands the coast refs the slots.
- s1284's lamp walk saw overflow 0 in 37 readings (`frames-release-2c-read.md`), which agrees.

**6. They are most of the light lists outside towns.** 7,028 of the 8,979 lit quarter chunks have a coast ref in
their list, and in the median one it is the only light. Of 153,507 exterior placements, 49,487 are reached by any
point light; 37,150 of those (75%) by coast refs only, 33,917 of them under the water (kelp, kollops, rocks,
slaughterfish spawns). A non-empty list costs a `LightListCallback` StateSet and a light buffer per object per
pass (`index.html`'s F46 comment), in the main pass and again in the refraction pass (`refraction = true` on every
tier). It is CPU spent mostly on things under the water, at a few lights per object (p50 1, p90 2, max 6). In towns
they are a small share of the frame's lights (Seyda Neen 6 of 29 within 8,192 units, Vivec 9 of 29, Khuul 13 of 27,
Balmora 0 of 39), so the per-object candidate loop does not grow much.

## What the community does

MGE XE never touched them (fixed-function lights, clamped). OpenMW's own answer is `classic falloff = true` plus
`clamp lighting = true`, which restores the original everywhere (and loses the brighter lamp pools the page wanted
for interiors). Shader packs (zesterer's, Wareya's) do not special-case them; their caustics are additive on top.
No asset or licence is involved in anything below: the lights are retail records, read at load.

## Proposal

The direction: keep the sea glow (it is Morrowind's), make it read as light in water rather than as hot discs, and
keep it off what stands above the water.

**SG1. The water lights keep the original's clamp (every tier, free, P1).** For the water-light family only, give
the light a constant attenuation of 1: the light becomes `1 / (1 + 3d / r)`, which never exceeds 1, is 0.66 at the
floor under the median light (where it is 1.95 today) and keeps the same reach. The floor shows its texture tinted
cyan, as the original did, but per pixel and soft. Lamps keep today's falloff, so the interiors the page brightened
are untouched.

**SG2. Their reach back to the original's (every tier, free, P2).** For the family only, divide the radius by the
1.75 multiplier when the light is made, so it reaches its record radius (1,024), as in the original. That removes
the faint cyan on dry land the original never had (19,903 vertices over 0.05 down to about 6,000) and shrinks every
coast ref's list footprint to a third of its area (fewer objects with a non-empty list).

**SG3. Water light stays in the water (every tier, P1).** A light placed below the water level lights only what is
below it. CPU part, free: in `LightListCallback`, skip a water light for a node whose world bound lies wholly above
the cell's water level (docks, walls, NPCs on the shore, the player standing in the shallows above the waist). That
covers the 3,400 dry objects. Shader part (mid and high): a per-light `underwater` bit and `if (worldPos.z >
waterLevel) skip` in the point-light loop, for terrain chunks that cross the shore line. Realism: light from under
the surface does not reach a dock; the surface's own glints are the water shader's job.

**SG4. Low cuts the water lights first (low, free, P2).** If the low tier ever runs below 32 lights (it runs 32
today), the cut must rank water lights after every other light; otherwise the tie rule (larger reach wins at gap 0)
gives them the slots (85 whole-cell and 16 half-cell chunks lose lamps at 8). In `lightcut.hpp`: a `water` flag on
`Light`, and `better()` compares it before the gap.

**SG5. With the new caustics, a softer pulse (high, look call, P3).** When the underwater note's U4 and the water
note's A3 draw a moving caustic pattern, the coast refs' 0.25-to-1.0 PulseSlow swing breathes on top of it. On high
only, narrow the swing to 0.6-1.0 for the family (`LightController` takes a floor), so the pattern moves and the
glow breathes gently. Low and mid keep the original pulse (they have no caustics).

**SG6. Under the water, the refraction pass may drop them (measure first, P3).** The refraction texture is dimmed by
the water's depth fade; if the coast refs' contribution through it is under a level step at the poses of the
underwater note's test, skip water lights in the refraction camera's lists (a `Mask_` check in the callback) and
keep them in the main and underwater views. Only with frames.

## How-to

1. **Mark the family (C++, both renderers).** In `apps/openmw/mwrender/animation.cpp` (`ObjectAnimation`'s
   constructor, the `addExtraLight` call for `ESM::Light`), pass a `water` flag: the base record's id starts with
   `blue coast ref` or `blue water ref`. Keep the prefixes in one settings line written by the page
   (`[Shaders] web water lights = blue coast ref,blue water ref`), so a mod's own water lights can be added without
   a bake. Store the flag on `SceneUtil::LightSource` (`setWaterLight(bool)`).
2. **SG1.** In `SceneUtil::createLightSource` (`components/sceneutil/lightutil.cpp`), after `configureLight`, for a
   water light `light->setConstantAttenuation(1.f)`. Nothing in the shaders changes: `calcAttenuation` already takes
   the constant term from the light buffer, and the WebGPU renderer reads the same buffer.
3. **SG2.** Same place: for a water light `lightSource->setRadius(radius / multiplier)` with the multiplier from
   `Settings::shaders().mLightRadiusMultiplier`; keep `configureLight`'s attenuation on the record radius.
4. **SG3, CPU.** In `LightListCallback::pushLightState` (`lightmanager.cpp`), before the candidate test: if the
   light is a water light and the node's world bound's lowest point is above the current water level
   (`MWRender::Water::getHeight()` through a value the light manager holds, set by `RenderingManager` each frame),
   skip it. One branch per candidate.
5. **SG3, shader (mid, high).** Pack the flag into the light buffer's spare component (the specular alpha) on both
   renderers' paths, pass the water level as a uniform (the water shader already has it), and in
   `lighting_fragment_impl.glsl`'s loop `if (lcalcIsWater(i) && worldPos.z > waterLevel) continue;`. Add the define
   to the WebGPU corpus (`permutations.mjs`), as WP2 asks of every new define.
6. **SG4.** `lightcut.hpp`: `bool water` in `Light`; `better()` sorts `water` after not-`water` before the key. Extend
   `wasm-build/lightcut-hosttest/test.cpp`: at max 8, a chunk with 10 lamps and 4 coast refs keeps 8 lamps.
7. **SG5.** `lightcontroller.cpp`: a minimum brightness member (0.25 today), set to 0.6 for water lights when the
   high tier's caustics are on.
8. **Test.** Run the page with `?seaglow=0` (all of the above off) against the default:
   - a Seyda Neen harbour dive at noon and at midnight (the underwater note's first frame): the floor under the
     nearest coast ref, the peak level and the hot spot's radius (today about 2x the texture over 2.4 m; with SG1
     the texture tinted, no clipping);
   - the Seyda Neen docks at midnight from the shore (SG3: the dock planks lose their cyan breathing, the water
     keeps it);
   - `?maxlights=8` at Ebonheart's docks for SG4 (`window.__omwLightStats` overflow and the lamps' pools);
   - s1284's lamp walk unchanged (no lamp changes its pool);
   - unit tests: the host light-cut test (SG4) and a source check in `server/test/lightcut.test.ts` that the water
     flag reaches the cut.

## Cost per tier

| item | low | mid | high |
|---|---|---|---|
| SG1 constant attenuation for water lights | free | free | free |
| SG2 record reach | saves (fewer lit objects) | saves | saves |
| SG3 CPU skip above water | about free (one branch per candidate) | same | same |
| SG3 shader skip | off | one compare per light per pixel | same |
| SG4 cut order | free (matters only below 32) | free | free |
| SG5 softer pulse | off | off | free |
| SG6 refraction skip | measure | measure | measure |

All of it is an engine rebake (C++; SG3's shader half also a WebGPU corpus regeneration); no peer change, no data,
no licence. Order: SG1 + SG2 + SG3 (CPU) in one bake with the dive frames, SG4 with any change to low's light
budget, SG5 with U4, SG6 only if the frames show the refraction pass carries nothing.

## Implementation spec (pass 57, OT3-1191): SG4 + MD2, cut classes

Lines at `1d69b3510`. The cut (`components/sceneutil/lightcut.hpp`) and its caller (`lightmanager.cpp:838-855`) are
in since `980a6a6b0`.

| piece | where | change |
|---|---|---|
| class on the source | `SceneUtil::LightSource` (`lightmanager.hpp:105-141`) | `std::uint8_t mCutClass = 0` with get/set (0 lamp, 1 water/glow, 2 negative) |
| negative | `createLightSource` (`components/sceneutil/lightutil.cpp:115-135`), the `esmLight.mNegative` branch (:130) | `lightSource->setCutClass(2)` |
| water | where OT3-1171 step 1 flags sea-glow lights (not in yet) | `setCutClass(1)`; until OT3-1171 lands, MD2 ships alone |
| cut input | `LightCut::Light` (lightcut.hpp: `x, y, z, reach, id`) and the fill at lightmanager.cpp:848-851 | add `int cls`; fill from `getCutClass()` |
| rank | `LightCut::select`'s `better` | compare `cls` first (lower wins), then the existing key/held/reach/id |
| switch | `[Shaders] web light cut classes = true` (settings-default.cfg + `categories/shaders.hpp`) passed into `select` as a bool; page `?cutclass=0` | false = today's order exactly |

- **Tests:** `wasm-build/lightcut-hosttest/test.cpp` (run by `server/test/lightcut.test.ts`): at max 8, 10 lamps + 4
  coast refs keep 8 lamps; 8 lamps + 3 negative keep the 8 lamps; with classes off the old result bit-for-bit (the
  existing 800-split test unchanged); source check that `mNegative` reaches `setCutClass(2)`.
- **Parity:** at the page's 32 lights nothing changes (pass-40 model: no visible chunk overflows): s1284's lamp walk
  with `?cutclass=0` vs default, `__omwLightStats` `changed` and `overflow` equal, frames identical.
- **Target:** at `?maxlights=8` at Ebonheart's docks and Sadrith Mora, every lamp pool kept (`overflow` > 0 but no
  lamp lost to a coast ref); CPU cost: one byte compare per candidate, nothing measurable.
- **Risks:** none at 32; a negative light that was meant to win a slot in a dark crypt now loses it only when more
  than max lights reach the object (never at 32 indoors per pass 40). Engine rebake; no peer, shader or WGSL change.
- **Harness runs:** batch items 23 (baseline, now) and 24 (after the bake) in `SESSION-LOG.md`, pass 57.

**Re-checked at 84a1a3eba (pass 96).** `lightmanager.cpp:838-855`, `lightmanager.hpp:105-141`, `lightutil.cpp:115-135`, `lightcut.hpp`, `util.glsl`, `lightcut-hosttest`: hold. Tonight's merges: OT3-1546's ?lightquad=A|B changes every light's falloff, so the radius a cut class compares against changes too; OT3-1191's cut-class A/B runs with lightquad off. OT3-1538: none (material uniforms, not lights). OT3-1548/1549/1555: none.
