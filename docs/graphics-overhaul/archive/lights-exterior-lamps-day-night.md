# Exterior lamps by day and by night: 731 lanterns, streetlights, torches and fires, measured

Area: lighting (exterior point lights). Priority: **P1** for LE1 (it is the measured case for the mood-lights note's
MD3), P2 for LE2 and LE3. Read 2026-12-01 (twenty-sixth standing agent, pass 29) from the retail ESMs (`LIGH`
records and every exterior placement of a light with a model), the lamp NIFs' `AttachLight` nodes, the `LAND`
heights, and the code at `13f78f0d2` (`openmw/components/sceneutil/lightutil.cpp`, `play/index.html` 3391-3419,
`openmw/files/settings-default.cfg` 459 and 510, `openmw/files/openmw.cfg` 12-21). No frame was taken; the numbers are a
terrain model, like the mood-lights and sea-glow notes'. Related: `lights-mood-negative-darkness-daylight.md` (MD3,
the day cap this note measures; MD4), `lights-sea-glow-blue-coast-refs.md` (SG1, SG2), `fire-flames-candles-torches.md`
(FL1, the flames themselves), `lighting-interior-quality.md` (I1), OT3-1071 (the cut), OT3-1110 and OT3-1109 (HDR,
eye adaptation), OT3-1113 (night readability).

## Why it matters

The mood-lights note found the model-less glow lights shining at noon. The queue asked the same question of the
ordinary lamps: the 731 exterior placements of a light **with a model** (streetlights, hanging lanterns, paper
lanterns, torches, camp fires and braziers). They are what lights a Morrowind town at night, and the street at noon
is where every player first walks.

- **At noon the web lights 54x the land the original did.** The lamps' pools still show in full sun.
- **At night the web lights 2.9x the original's land.** Most of the extra is a soft amber skirt beyond the record
  radius, and in Balmora the street lamps reach the street at all for the first time. That part is a realism gain
  worth keeping (LE2).
- **96 lamps put a hot spot over the texture's own colour on the ground below them** (68 of them fires and
  braziers). MD3 as written caps it into the original's flat plateau; a soft knee (LE1) keeps the gradient.

## Today (data and code read)

### The lamps

731 exterior placements of 73 light records with a model (Morrowind, Tribunal and Bloodmoon). Every lamp record but
a handful has the same colour, (245, 140, 40): an oil flame, about 1,900 K.

| class | placements | radius (most placed records) | light height above the land, p50 | ground peak below the lamp, p50 / p90 |
|---|---|---|---|---|
| streetlight (`light_de_streetlight_01*`) | 237 | 223 (139), 512 (39 + 18), 128 (23) | 1,618 (Vivec, Ebonheart, Sadrith Mora: platforms) | 0.07 / 0.35 |
| hanging lantern (`light_com_lantern_*`, `light_de_lantern_*`, `light_ashl_lantern_*`) | 252 | 128-512 | 256 | 0.23 / 0.70 |
| paper lantern (`light_de_paper_lantern_*`) | 73 | 200-512 | 458 | 0.28 / 0.71 |
| torch (`light_torch_01*`, `light_tikitorch00`, `torch_256`) | 87 | 256-420 | 135 | 0.66 / 1.30 |
| fire, fire pit, brazier, log pile | 76 | 256-512 | 65 | 1.68 / 4.56 |
| candle (outdoor shrines) | 6 | 100 | 485 | 0.07 |

- The light sits at the model's `AttachLight` node (`lightutil.cpp` `addLight`), or at the object's origin when the
  NIF has none. 96 of the 138 light NIFs have one: the common lantern hangs it 17 units below the hook, the torch
  67 units up the shaft, the pit fire 38 up. `light_de_streetlight_01.nif` and the paper lantern have none, so their
  light is at the placement point. (Offsets were read from the node's translation; rotation and parent transforms
  were ignored, which is right for upright lamps.)
- "Ground peak" is `r / (3 h)`, the light straight below on flat land, from the attenuation the page uses
  (`openmw.cfg`: linear, `LinearValue 3`, `LinearRadiusMult 1`, no constant or quadratic term). Over 1 means the
  lamp alone lifts the ground over its texture colour. **96 placements do**: 68 fires and braziers, 18 torches,
  7 lanterns, 2 paper lanterns, 1 streetlight.
- 320 of the 731 carry the `Fire` flag (0x10): all torches and fires, and 151 of the lanterns. The flag cannot pick
  out the hot spots on its own.

### How the web lights them, against the original

- The original: fixed-function, per vertex, `r / (3 d)` up to the radius and nothing beyond (D3D's range), with each
  vertex's light sum clamped to 0..1. Sun plus ambient on sunlit land at Clear noon is already over 1, so a lamp
  added nothing there: **lamps vanished by day, by the clamp alone**.
- The web: per pixel (`force per pixel lighting = true`), unclamped (`clamp lighting = false`, `index.html` 3419),
  out to `light radius multiplier = 1.75` times the radius with a fade over the last quarter. The lamps are lit at
  any hour, as in vanilla (no record or script turns them off by day), so nothing hides them.

### Dry land changed by 10% or more (the mood-lights note's method: a 64-unit grid of `LAND` normals in each lamp's reach; Clear noon, sun at 60 degrees, against Clear night; million units², one exterior cell is 67)

| class | noon, web | noon, original | night, web | night, original |
|---|---|---|---|---|
| streetlight | 23.0 | 0.4 | 40.0 | 7.6 |
| hanging lantern | 33.9 | 1.1 | 68.5 | 20.2 |
| paper lantern | 15.3 | 0.1 | 29.5 | 7.4 |
| torch | 19.7 | 0.3 | 46.1 | 17.5 |
| fire, brazier | 15.2 | 0.1 | 53.8 | 28.4 |
| **all 731** | **107.1** | **2.0** | **237.9** | **81.1** |

By town (land only):

| town | lamps | noon web / original | night web / original |
|---|---|---|---|
| Balmora | 39 | 3.7 / 0.0 | 6.2 / **0.0** |
| Sadrith Mora | 39 | 7.9 / 0.4 | 14.7 / 5.3 |
| Suran | 23 | 2.7 / 0.0 | 4.5 / 0.1 |
| Gnisis | 12 | 2.4 / 0.2 | 5.1 / 1.8 |
| Pelagiad | 10 | 1.7 / 0.0 | 3.9 / 1.3 |
| Seyda Neen | 11 | 1.2 / 0.0 | 2.4 / 0.6 |
| Caldera | 19 | 0.5 / 0.0 | 0.8 / 0.0 |
| Ebonheart | 51 | 0.3 / 0.0 | 0.7 / 0.0 |
| the wilds (camps, shrines, forts) | 119 | 22.6 / 0.2 | 67.4 / 32.8 |

What the tables say:

1. **Noon: 107 against 2.** About 1.6 cells' worth of sunlit land carries a visible amber pool at noon on the web;
   in the original, almost none. The wilds' camp fires are a fifth of it; the towns' lanterns the rest.
2. **Night, Balmora: 6.2 against 0.** Balmora's lamps hang 259 units above the street (p50) with radius 223, so in
   the original the street was **outside every lamp's radius**: the lamps lit the walls beside them and the street
   stayed dark. On the web the 1.75x reach (390 units) brings a soft pool (peak 0.29) down to the cobbles. Caldera and
   Ebonheart are the same case on a smaller scale. A street lit by its lanterns is the realistic reading, and the
   colour and placement are Bethesda's, so the town stays recognisable.
3. **Night, everywhere: 2.9x.** The extra area is the skirt between the radius and 1.75x, where `r / (3 d)` is
   between 0.33 and 0.19 before the fade. The original ended at a third of the light's strength: on per-pixel shading
   that would be a hard ring, which is why the multiplier exists.
4. **Night hot spots.** Under fires and braziers the ground peak is 1.68 (p50) and 4.56 (p90): on the web the floor
   under a camp fire goes far over its texture colour (yellow-white, then flat once all channels saturate at the
   8-bit target). The original showed the texture colour exactly (the clamp). The 18 torches over 1 are the same in
   small.
5. Land only. The model counts no wall, platform or stall, so it misses most of what the 237 streetlights light in
   Vivec, Ebonheart and Sadrith Mora (1,618 units above the land: they hang over the cantons' walkways, not the
   ground), and the lanterns' walls everywhere. On walls, which face the sun less than the ground does, the noon
   excess is larger, not smaller.

## What the community does

- OpenMW upstream ships `clamp lighting = true` by default (`settings-default.cfg` 459), which reproduces the
  original day hiding at the cost of the plateau. The page turned it off for the smooth falloff (`index.html`
  3415-3419), and nothing replaced the day hiding.
- Upstream's `light radius multiplier` defaults to 1.75 (line 510 in our copy), the skirt that LE2 keeps.
- No community shader pack was found that fades exterior lamps by the sun; the packs that change lighting outdoors
  (`licences-realism-ports.md`) work on the sun, sky and fog. LE1 is our own.

## Proposal

**LE1. MD3 with a soft knee instead of a hard cap (every tier, free, P1).** The mood-lights note's MD3 caps the
exterior point-light sum per channel at `cap = max(0, 1 - (sun * shadow + ambient))`. Measured here, it takes the
731 lamps' noon pools from 107 back to the original's 2 (sunlit land has `cap = 0`), and it keeps a lantern's pool
under an awning or in a wall's shadow (mid and high, where `shadow` is there). But at night the same `min()` turns
the 96 hot spots into the original's flat plateau, which the page dropped the clamp to avoid. Use a knee:

`point = cap * (1 - exp(-point / max(cap, 1e-3)))`

- Near 0 it is `point` itself (slope 1), so the night skirt is unchanged and a street pool loses little (Balmora's
  0.29 becomes 0.25).
- It never reaches `cap`, so a lit pixel never passes the texture colour: no plateau, no blown disc.
- By day in the sun `cap` is 0 and the lamps vanish, as in the original. At dusk they fade in smoothly as `cap`
  rises.
- Example, a camp fire at night (`cap` 0.87, `point` 1.68): 0.74 instead of 0.87 flat (MD3's `min`) or 1.68
  (today).

One `exp` per channel per pixel, in exteriors only. This replaces MD3's step 6 formula; everything else in MD3 (the
`isExterior` uniform, interiors untouched, superseded by OT3-1110 and OT3-1109) is unchanged.

**LE2. Keep the 1.75x reach for exterior lamps (no change, a recorded decision, P2).** The original's radius cut is a
third of the light's strength: per pixel it would be a ring. The skirt is also what brings Balmora's lanterns down to
its street. Do not apply the sea-glow note's SG2 ("record reach") to lights with a model; SG2 and MD4 stay limited to
the model-less glow lights. If the maintainer prefers the original's darker streets, the A/B is a page key
(`?lampreach=1.0`, see the how-to), not a code fork.

**LE3. Night hot spots under fires and braziers lose their white core before HDR (every tier, free, P2).** LE1
already caps them under the texture colour. With OT3-1110's RGBA16F scene the cap goes, and the fires' ground peak of
1.7-4.6 becomes legitimate HDR light for the tone curve to roll off (with FL1's flame gain). Until then LE1 is the
whole fix; no per-record table, because the `Fire` flag marks 151 cool lanterns too.

**Not proposed:** switching lamps off by day (vanilla never did; the lamp's emissive shade and flame showing at noon
is right, a lit lantern does show in daylight); an inverse-square falloff outdoors (the interior note's I1 covers
it; outdoors the lamps are small and the linear falloff reads close enough at street scale).

## How-to

Files: `openmw/files/shaders/lib/core/lighting_fragment_impl.glsl` (`doLighting`, lines 21-52: the sun goes into
`diffuseLight` and is shadowed at 31-32, then `calcPointLighting` adds each point light into the same `diffuseLight`
at 52), `openmw/apps/openmw/mwrender/renderingmanager.cpp` (MD3's `isExterior` uniform),
`openmw/components/sceneutil/lightutil.cpp` (`createLightSource`, `configureLight`), `play/index.html` (the settings
block, 3391-3419), the WebGPU corpus (`permutations.mjs`, as WP2 asks of every shader change),
`wasm-build/mp-scenarios/s1280-*.mjs` (poses).

1. **LE1 (with MD3, one change).** Do MD3's step 6 as written, but with the knee. In `doLighting`, after line 32
   `diffuseLight` holds the shadowed sun; give the point loop its own `vec3 pointDiffuse = vec3(0.0)` and
   `vec3 pointSpecular = vec3(0.0)` (pass them to `calcPointLighting` instead of `diffuseLight` and
   `specularLight`), then after the loop:

   ```glsl
   if (isExterior) {
       vec3 cap = max(vec3(0.0), vec3(1.0) - (diffuseLight + ambientLight));
       vec3 k = max(cap, vec3(1e-3));
       pointDiffuse = cap * (vec3(1.0) - exp(-max(pointDiffuse, vec3(0.0)) / k));
       pointSpecular = cap * (vec3(1.0) - exp(-pointSpecular / k));
   }
   diffuseLight += pointDiffuse;
   specularLight += pointSpecular;
   ```

   `ambientLight` here is the cell's ambient (exterior point lights are created with ambient 0,
   `createLightSource`'s last argument), so `cap` is exactly the original's headroom. The same edit goes into
   `lighting_vertex_impl.glsl` for the vertex-lit paths (particles with `particle point lighting`).

   The specular gets the same knee, so a lamp's highlight also stays under white by day. Negative lights: MD1 moves
   them to the ambient term first; if MD1 is not in, keep their negative part outside the knee (the `max` above drops
   it, so add `min(pointDiffuse, 0)` back after).
2. **LE2's A/B key** (optional, only if the maintainer asks): `play/index.html` reads `?lampreach=N` into
   `light radius multiplier = N` (default stays 1.75), as `?lightdist=` does. Nothing else.
3. **Test (one bake; the page's `?clamplight=1` is the original's reference, `?moodlights=0` today's look):**
   - s1280 new poses, Clear weather pinned:
     - `balmora-lanterns-noon` (Balmora's main street at 14:00, facing a hanging lantern beside an awning):
       the lantern pools on sunlit ground match `?clamplight=1` within one level step; under the awning the pool is
       still there.
     - `balmora-lanterns-night` (same pose at 22:00): pool luma within 15% of today's (near linear at street
       scale: Balmora's ground peak 0.29 becomes 0.25 at `cap` 0.87), no ring at the radius.
     - `camp-fire-night` (an Ashlander camp's fire pit, Urshilaku Camp, at 23:00): the ground under the fire under the texture colour
       (no pixel of the disc at 255 in any channel today's frame does not already have), and no flat plateau: the
       luma must still fall monotonically from the centre (count the pixels in the disc whose luma equals the
       disc's max: today `?clamplight=1` gives a plateau, LE1 must not).
     - `sadrith-mora-dusk` (19:00): the lanterns fade in over the hour, no step between two frames a game minute
       apart.
   - Night readability (OT3-1113): the Balmora night frame's street luma must not fall below today's.
   - Unit test: `server/test/lightcut.test.ts`-style source check that the knee is inside the exterior branch, and
     a shader host test (the light-cut host test's harness) of the knee at `cap` 0, 0.46 and 0.87.

## Cost per tier

| item | low | mid | high | notes |
|---|---|---|---|---|
| LE1 knee on MD3's cap | 3 `exp` + 6 ALU per pixel in exteriors (shader lighting; under 0.05 ms at 1080p on an iGPU) | same | same | replaces MD3's `min`; WebGPU corpus regenerated |
| LE2 keep the reach | 0 | 0 | 0 | a recorded decision; the A/B key is one page line |
| LE3 fire hot spots | 0 (inside LE1) | 0 | 0 | HDR later (OT3-1110) |

- Download: none. Memory: none. Licences: none (our code, retail data only).
- **Needs:** an engine rebake (shaders), the WebGPU corpus, and the four s1280 poses. It ships with MD3 or instead of
  MD3's step 6, never alone.
