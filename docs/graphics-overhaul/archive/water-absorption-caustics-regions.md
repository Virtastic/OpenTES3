# Water that reads as water: absorption by colour, caustics on the shallows, and a colour per region

Area: realism track R4 (water). Priority: **P2**. Goes with OT3-1147 (depth colour and shore foam), OT3-1156
(reflections re-judged), OT3-1153 (SSR). Those tickets cover the foam band and the reflections; this note is about
**the body of the water**: how light dies in it, what the floor looks like through it, and why the Bitter Coast and
Azura's Coast should not be the same water. Researched 2026-12-01 (fourth standing agent) from `water.frag` and a
read-only walk of every LAND record in the three masters. **Revised 2026-12-01 (sixth standing agent):** the region
borders on the water measured (every exterior CELL's region against its LAND), which changes A2 from a per-player
region colour to a world-space water map baked at startup; see "Region borders on the water" and A2.

## Today (code read)

`fsroot/resources/shaders/compatibility/water.frag` (the web copy; `openmw/files/shaders/` mirrors it):

- Through the water the refracted scene is faded toward **one grey-teal colour**, `WATER_COLOR = (0.090, 0.116, 0.127)`
  times the sun fade (`:47`, `:186`), with a curve over `VISIBILITY = 2500` units (about 35 m) of the distorted view
  depth (`:13-15`, `:225-229`). All three colour channels fade at the same rate, so shallow water over sand is the
  sand darkened toward grey, never turquoise; deep water is the same grey everywhere in Vvardenfell and Solstheim.
- Sun scattering adds a fixed cyan (`SCATTER_COLOUR (0, 1, 0.95)`, `:32-33`, `:236-240`) near the sun.
- The shore fade (`@wobblyShores`, `:257-267`) and the refraction depth (fixed by OT3-1014) are in place; reflections
  are sky only by default (`play/index.html:3061-3066`, OT3-1156).
- Nothing lights the sea floor from above: no caustics anywhere.
- Underwater (camera below the surface) the fog colour and distance come from the fallback values
  (`renderingmanager.cpp:788-811`), also one colour for the whole game.

## What the land gives (measured)

Every LAND record of Morrowind, Tribunal and Bloodmoon (1436 cells, 6.07 M height points; heights from VHGT, sea level
0; about 70 units per metre):

| region | points under water | share of region | < 64 u (< 1 m) | 64-256 | 256-512 | 512-1024 | 1024-2048 | 2048-4096 |
|---|---|---|---|---|---|---|---|---|
| all | 2.67 M | 44% | 3% | 10% | 14% | 20% | 29% | 25% |
| Azura's Coast | 944 k | 69% | 3% | 12% | 17% | 21% | 27% | 21% |
| Sheogorad | 513 k | 72% | 2% | 7% | 11% | 24% | 38% | 19% |
| Bitter Coast | 377 k | 73% | 4% | 11% | 16% | 17% | 22% | 29% |
| West Gash | 354 k | 44% | 1% | 5% | 7% | 16% | 46% | 25% |
| Ascadian Isles | 200 k | 45% | 4% | 17% | 20% | 31% | 16% | 13% |
| Solstheim (Hirstaang, Felsaad, Moesring, Isinfier) | 264 k | 27-57% | 2-9% | 6-11% | 6-8% | 8-15% | 20-25% | 43-56% |

What it means:

- **Shallows are a quarter of the sea.** 27% of the underwater points are under 7 m (512 units): the beaches of the
  Ascadian Isles (41%), the Bitter Coast's channels (31%), Azura's Coast's islands (32%). This is the water a player
  stands next to, looks into from docks and wades through, and it is exactly where a single grey fade looks least
  like water.
- **The rest is 15-57 m deep:** past the floor's visibility in any real sea, so a deep colour per region (not the
  floor) is what the player sees there.
- Solstheim's sea drops fast (half of it past 29 m): cold, dark water by the numbers as well as by the art.

### Region borders on the water (measured, pass 9)

Every exterior CELL's region (1559 cells, grid x -29..23, y -19..28) against its land, plus an **enclosure** value per
water point: the share of land within 1.5 cells (12,288 units, about 175 m) of it, from the WNAM grid (9x9 heights per
cell, which the engine loads for every LAND record at startup):

- **The Bitter Coast region is mostly open sea.** Three quarters of its water samples have enclosure under 0.12 (median 0.01);
  only 13% are above 0.3 and 7% above 0.45. The swamp channels people mean by "Bitter Coast water" (between Hla Oad,
  Gnaar Mok and the coast north of Seyda Neen) are that 7-13%. The rest is the open Inner Sea: the region reaches from
  the coast out to the grid's western edge.
- **Seyda Neen is "Bitter Coast" and its harbour is open sea.** Cell -2,-9 and the bay south of it (-2..0, -10..-12)
  are Bitter Coast, with enclosure near 0. The Bitter Coast / Ascadian Isles line runs **straight through open sea**
  along x = 0 / 1 from y = -13 to -8, between Seyda Neen and Ebonheart and Vivec (10 wet cell borders); Ebonheart's
  cell 1,-13 sits on it.
- **Other wet borders between proposed colour classes:** clear / northern 11 (Azura's Coast and Ascadian Isles
  against Sheogorad and the West Gash), cold / open ocean 10 (Solstheim's coast against the cells with no CELL record),
  northern / swamp 5 (Bitter Coast against the West Gash), Ashlands / northern 5, cold / northern 3. The 80,595 water
  samples outside every region (no CELL record, the ocean round the edges) need a default.
- **Grazelands and Molag Mar water is inland** (enclosure 0.6-0.8): lakes and lagoons, not sea.

So a colour keyed on the player's region (A2 as first written) would paint the harbour of the starting town and the
whole sea to Vivec olive-brown, and every border crossing would recolour all the water on screen at once, including
water far away in another region.

## Proposal

**A1. Absorption by colour (Beer-Lambert) instead of one fade.** Light through water loses red first, then green,
blue last; silt and plankton add a colour of their own. Replace the `:225-229` fade with
`refraction = refraction * exp(-k * d) + deep * (1 - exp(-s * d))`, with `d` the distorted refraction depth in metres
(units / 70), `k` a per-channel absorption and `s` a scattering rate. Clear coastal water (`k = (0.30, 0.06, 0.03)` per
m): red is half gone at 2.3 m, green at 11 m, blue at 23 m, so 1-3 m of water over sand turns turquoise, 10 m over
rock turns blue-green, and the deep reads as the region's colour. The same constants on the reflection side do
nothing (reflections are unchanged).

**A2. A water colour per place, from a world-space water map (revised in pass 9).** The masters already say which
kind of water each place has; the art does too (the Bitter Coast's swamp textures, Azura's Coast's pale rocks,
Solstheim's ice). A small data table, region id to `{k, s, deep}`, is **baked at startup into a world-space texture**
(not a per-player uniform): each water texel takes its region's class, the swamp class applies only where the water
is enclosed (`turbid = swampiness(region) * smoothstep(0.25, 0.5, enclosure)`, so the Bitter Coast's channels are
olive and its open sea, Seyda Neen's harbour included, is the clear coast), texels outside every region take the
default, and the texture is sampled with bilinear filtering by world position, so a border is a smooth gradient over
about one cell in the world, never a recolour of the whole screen. Distant water shows its own place's colour:

| water | regions | k (R, G, B per m) | deep colour (linear) | look |
|---|---|---|---|---|
| clear coast | Azura's Coast, Ascadian Isles, Molag Mar, Grazelands, the default | 0.30, 0.06, 0.03 | 0.02, 0.10, 0.13 | turquoise shallows, teal deep |
| swamp | Bitter Coast, enclosed water only (the open Bitter Coast sea takes the clear coast) | 0.45, 0.30, 0.42 | 0.07, 0.08, 0.04 | olive-brown, the floor gone in 2-3 m |
| northern sea | Sheogorad, West Gash coast | 0.38, 0.11, 0.07 | 0.02, 0.06, 0.09 | blue-grey, darker |
| cold sea | Solstheim (Hirstaang, Felsaad, Moesring, Isinfier) | 0.40, 0.12, 0.08 | 0.02, 0.05, 0.08 | slate, clearer than the swamp |
| cave and interior pools | interiors | 0.50, 0.35, 0.40 | 0.03, 0.04, 0.03 | dark, murky |

The values are a starting point for the maintainer's look call (s990 sheet), not a decision. Underwater fog takes the
same `deep` colour, so diving in matches what was seen from above.

**A3. Caustics on the floor, inside the water shader.** The water shader already knows where the floor is: the
refraction depth gives the distance along the view ray, so the floor point is `surface + viewDir * realWaterDepth`.
Shade a caustic pattern at that point's world xy (a procedural pattern, two scrolled layers of a cheap cellular
noise, no texture, no asset) and add it to the refraction colour, scaled by the sun's height and visibility, the
weather (none under overcast, rain and ash), and `exp(-k_g * floorDepth)` so it fades out past about 5 m. No new pass,
no change to the terrain or object shaders, only on water pixels. Sun-dappled shallows are the strongest single
"real water" cue after colour.

**A4. Sun scattering takes the region's colour.** `SCATTER_COLOUR` becomes `deep * 4` (clamped), so the glow under the
sun is teal on Azura's Coast and olive on the Bitter Coast instead of the same cyan.

Shore foam (OT3-1147) and reflections (OT3-1156, OT3-1153) are unchanged by this note; foam reads better over A1's
turquoise than over grey.

## How-to

Files: `fsroot/resources/shaders/compatibility/water.frag` and its `openmw/files/shaders/compatibility/` mirror,
`openmw/apps/openmw/mwrender/water.cpp` (`ShaderWaterStateSetUpdater` `:689`, `Water::update` `:896`,
`Water::changeCell` `:855`), `openmw/apps/openmw/mwrender/renderingmanager.cpp` (`:788-811`, underwater fog colour),
new `files/data/water/regions.yaml` (copied into `fsroot/resources/vfs/water/` by `link-openmw.sh` like
`meshfixes.yaml`), `wasm-build/webgpu/permutations.mjs` (water programs `:230-231`), `play/index.html` (TIER and `?`
switches).

1. **Data.** `regions.yaml`: a list of `{regions: [ids], k: [r,g,b], s: [r,g,b], deep: [r,g,b], caustics: 0..1,
   swampiness: 0..1}` plus a `default` (the clear coast, also for water outside every region) and an `interior` entry;
   the swamp class has `swampiness: 1` and lists the Bitter Coast, and the Bitter Coast's own entry is the clear coast
   with `swampiness: 1` (so only its enclosed water turns olive). Loader in `water.cpp` (parsed once at startup, like
   the mesh-fix list; a host gtest for the parse and the default).
2. **The water map (A2).** Bake it in the global map's startup work item (`globalmap.cpp` `CreateMapWorkItem::doWork`
   `:146-200` already walks every cell's WNAM on a worker thread; it is skipped on the headless peer, which needs no
   map). Per WNAM sample (9 per cell): land or water (`wnam < 0`), the cell's region (`ESMStore` CELL), the enclosure
   from a summed-area table over the land mask (box radius 13 samples = 1.5 cells; under 5 ms native for the
   477 x 432 grid of the three masters, measured 168 ms in Python), then `turbid = swampiness * smoothstep(0.25, 0.5,
   enclosure)`. Store at 3 texels per cell (159 x 144, RGBA8, 92 KB): RGB the class's `deep` colour (sRGB-encoded),
   A the turbidity; `k` and `s` are mixed in the shader between the region class's values and the swamp's by A, and
   a second RG8 texture carries the class index if more than two sets are needed. The grid origin and size go to two
   uniforms (`waterMapOrigin`, `waterMapScale`). Mods that add land (OT3-278's route) change WNAM and region data,
   and the bake follows them, since it runs on the loaded content.
3. **Uniforms.** In `ShaderWaterStateSetUpdater::setDefaults` add the water map sampler, `waterMapOrigin`,
   `waterMapScale`, `causticStrength` (float) and the interior set (`waterAbsorb`, `waterScatter`, `waterDeep`, used
   in interiors instead of the map). Caustic strength times the weather's sun visibility (`WeatherManager`), 0 in
   rain, ash and blight. The underwater fog (step 5) reads the map at the camera's position, smoothed over about 3 s.
4. **Shader (A1, A4).** Under a new define `@webWaterAbsorb`: `vec4 wm = texture2D(waterMap, (worldPos.xy -
   waterMapOrigin) * waterMapScale);`, `waterDeep = wm.rgb` (linearised), `waterAbsorb = mix(classK, swampK, wm.a)`,
   the same for `waterScatter`; `float dm = waterDepthDistorted / 70.0;` then
   `refraction = refraction * exp(-waterAbsorb * dm) + waterDeep * sunFade * (1.0 - exp(-waterScatter * dm));`
   replacing the `VISIBILITY`/`DEPTH_FADE` mix; `SCATTER_COLOUR` becomes `min(waterDeep * 4.0, vec3(1.0))`. Keep the
   old path under `#else` for the A/B.
5. **Shader (A3).** Under `@webWaterCaustics`: `vec2 floorXY = worldPos.xy + viewDir.xy * realWaterDepth;`
   (`worldPos` is already a varying of the fragment shader, `:64`; `viewDir` is `:152`; `realWaterDepth` is a
   view-depth difference, close enough to the ray length for a pattern), `float c = caustic(floorXY / 180.0,
   waterTimer)` (two layers
   of a 2D cellular noise, offset and scrolled at 0.05 and -0.035 per second, `pow(1 - minDist, 6)`), then
   `refraction += sun.diffuse.rgb * c * causticStrength * 0.35 * exp(-waterAbsorb.g * floorDepth / 70.0)` with
   `floorDepth = realWaterDepth * viewFactor` (the vertical estimate the shore fade already uses, `:262`). Skip when
   the camera is underwater (that view has its own fog) or `causticStrength` is 0.
6. **Underwater fog.** `renderingmanager.cpp:792`: when underwater, the fog colour is the water map's `deep` at the
   camera (times the sun fade) instead of the fallback colour; the fog distance stays.
7. **Settings per tier.** `[Water] web absorption = true` (all tiers: a few ALU), `[Water] web caustics` low false,
   mid true, high true; page `?waterabs=0`, `?caustics=0`; both defines added to the water permutations in
   `permutations.mjs`, WGSL regenerated, `server/test/webgpu-wgsl.test.ts`.
8. **Frames.** s990 OT3-957's views (coast, bay, shore) at Seyda Neen (open sea: must come out clear coast, not
   olive) and a Bitter Coast channel view (enclosed: swamp; e.g. between Hla Oad and Gnaar Mok, cells x -8..-4, y -4..4),
   and a view on the Ascadian Isles beach (clear coast) at hours 8, 12 and 17, Clear and Overcast,
   `?waterabs=0&caustics=0` against the default; s1001's `dock` and `shore` on both renderers for parity (ssim >=
   0.80); s992's region walk (cell -2,-8 to -2,-7) and a pier view across the bay toward Ebonheart (the border at
   x = 0 / 1 runs through that water: a gradient, no seam); s989 frame cost on the coast. A host gtest on the bake:
   Seyda Neen's harbour texel has turbidity under 0.1, a channel texel near Hla Oad above 0.5. Pass: the scenarios'
   own checks; the look is the maintainer's call on the sheet.

**Cost per tier:** A1/A2/A4: about 10 ALU per water pixel, every tier (~0.02 ms at 1080p with a third of the screen
water; plus one texture fetch for the water map). A3: about 30-40 ALU per water pixel (two noise layers), mid and
high (~0.05-0.1 ms on an iGPU). CPU: the bake, a few ms once at startup on the global map's worker thread. Memory:
the 92 KB water map and a few uniforms; the YAML about 2 KB. Download: the YAML. **Needs:** engine rebake (shader,
`water.cpp`, `globalmap.cpp`, the fog line) and the WG5 regeneration; no peer rebuild.
