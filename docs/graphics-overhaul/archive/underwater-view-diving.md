# Underwater: what a diving player sees, and how to make it read as water

> **Pass 340:** the 35 m wall and the night colour described here are mended in the code (OT3-1326, OT3-1335). No picture under water exists yet. See [`weather-against-the-original.md`](../weather-against-the-original.md).

Pass 26 (2026-12-01), OT3-1065. Notes only. Code read on `OpenTES3` (`f202699ac`; the files named here are the same
on the research branch) and the masters read with pure-Python scratch readers (nothing in the repo). **No underwater
frame exists anywhere yet** (no scenario dives: s993 "shadow swim" is a shadow test on land), so every look claim
below is from code and data and is marked where a frame must confirm it.

Related: `water-absorption-caustics-regions.md` (the water seen from above: A1 absorption, A2 the region map, A3
caustics; its step 6 recolours the underwater fog by region), `fog-exterior-aerial-weather.md`,
`interior-fog-distance-colour.md` (the same kind of finding for interiors), OT3-1071 (light cut), OT3-1147 / OT3-1156
(water tickets).

## Why it matters

- 44% of the land's height samples are under water (6.07 M samples over 1,540 `LAND` records). Under the sea the
  floor is at p10 200 units, p25 472, p50 1,128, p75 2,032 (2,048 is the default floor of empty cells): 66% of the
  sea floor is deeper than 10 m (700 units), 38% deeper than 21 m.
- Diving is a game loop, not scenery: **3,164 pearl kollops** (`kollop_01..03_pearl`) lie on the exterior sea floor,
  with 1,424 creature placements more than 100 units down (`h2o_*` levelled lists 896, slaughterfish 381,
  Bloodmoon's water horkers 131, dreugh 6, the rest scattered). Exterior placements more than 100 units under the surface: 37,770 statics (kelp 17,290, Telvanni
  and Vivec foundations 9,559, rocks 4,412, barnacles 3,139, cave mouths 2,840), 3,235 containers, 1,367 lights.
- Interiors: 237 of 1,340 interiors carry water; 43 of the 54 shipwreck cells, and 37 cells hold more than 20
  placements under their water (Madas Grotto 750, Vassamsi Grotto 745, Mul Grotto 588, Eluba-Addon Grotto 587,
  Akimaes Grotto 549, Koal Cave 409, the Vansunalit Egg Mine 182).

## Today (code read)

**1. The web sees a third as far under water as the original, and the time of day does nothing.** The page turns
`[Fog] use distant fog = true` on every tier (`play/index.html`, `?modernfog=0` is the only way off). On that path
`FogManager::configure` (`openmw/apps/openmw/mwrender/fogmanager.cpp`) takes the underwater range from the settings,
`distant underwater fog start = -4096`, `end = 2457.6` (`openmw/files/settings-default.cfg:141-143`, upstream's
defaults, never tuned for the web), the same in every weather, every hour and in interiors. The classic path, which
the original's numbers come from, uses `start = min(vd, 7168) * (1 - f)`, `end = min(vd, 7168)` with `f` from the
fallbacks: `Water_UnderwaterDayFog 2.5`, `SunriseFog 3`, `SunsetFog 3`, `NightFog 4`, `IndoorFog 3`
(`openmw/files/openmw.cfg:59-63`, read in `weather.cpp:614-616, 896`). Linear fog (`fog.glsl`, `radial fog = true`):

| distance | web (all hours) | original, day (f 2.5) | original, night (f 4) |
|---|---|---|---|
| 0 (at the eye) | 63% | 60% | 75% |
| 10 m (700) | 73% | 64% | 78% |
| 20 m (1,400) | 84% | 68% | 80% |
| 35 m (2,458) | **100%** | 74% | 83% |
| 50 m | 100% | 80% | 87% |
| full fog at | **35 m** | 102 m (7,168) | 102 m |

So a pearl diver at the surface looking straight down at the median floor (1,128 units, 16 m) sees it 80% fog on the
web (the original 66%), and 25% of the sea floor (deeper than 2,032) is 94-100% fog from the surface. The first 63%
of the fog is there at zero distance: a kollop at arm's length is already two-thirds teal ("soup"). The original had
that too (60%), so the soup is Morrowind's; the 35 m wall is ours.

**2. The colour ignores the light.** `FogManager::getFogColor(true)` = `0.85 x Water_UnderwaterColor (12, 30, 37) +
0.15 x the weather's fog colour`. Clear noon: (41, 60, 70); Clear midnight: (12, 27, 33). The midnight sea is 2-3x
brighter than the midnight fog above it (9, 10, 11) and nearly as bright as noon's in green and blue, so a night dive
looks like a dim afternoon. Overcast, rain and ash change it by 15% at most. The region does not matter (Bitter Coast
swamp = Azura's Coast).

**3. Everything under the water is lit as if it were in air.** The sun reaches the floor at full strength with its
hard shadow, in white light: a red kollop is red at 20 m, only fogged. Real water takes red first (clear coast
`k = (0.30, 0.06, 0.03)` per m: red half gone at 2.3 m, green 11 m, blue 23 m; the water note's A1 table), both on
the way down to the floor and on the way back to the eye.

**4. The original's own trick is still there: 1,629 pulsing cyan lights on the sea floor.** `blue coast ref 1024`
(1,614 placed) and `blue coast ref 512` (15): colour (0, 165, 200), radius 1,024 / 512, flag `0x100` (PulseSlow), no
model; a quarter sit deeper than 769 units (11 m), half deeper than 361, three quarters deeper than 151; at most two
within 1,024 units of each other; in 514 exterior cells. Interiors use `blue water ref *` (33, 190, 199, FlickerSlow). They are Bethesda's caustics: a slow
cyan breathing on the floor. On the web they are ordinary point lights: they take a slot in the per-object light
list (OT3-1071's cut decides whether a shore lantern or the cyan ref wins) and 23% of them (367) reach dry land within
their radius (nearest dry ground p50 653 units), so docks and shore walls breathe cyan at night. Keep them (they are
Morrowind's look); see U4 for how the new caustics sit with them.

**5. The surface seen from below (code read; a frame must confirm).** `water.frag` uses the water-to-air index when
`cameraPos.z < 0` (`:157`), so `fresnel_dielectric` gives total internal reflection beyond 48.6 degrees from the
vertical (Snell's window). Inside the window the refraction RTT shows the world above (its mask has `Mask_Sky` and
`Mask_Sun`, `water.cpp:374-376`), brightened `x1.5` (`:222`), but **not compressed**: the shader samples the RTT at
the pixel's own screen position, so the whole sky does not squeeze into the 97-degree window. Outside the window the
shader shows `reflection`, and on exteriors the reflection RTT draws **only the sky** (`reflection detail = 0` on the
web, `calcNodeMask` `:470-478`), so the ring beyond Snell's window most likely shows mirrored sky where real water
shows the dark of the depths. The sun's specular is zero from below (the reflected view points down). Fog then
covers most of it (the window's edge from 2 m deep is about 210 units away: 66% fog).

**6. Nothing is cut when nothing can be seen.** Under water every pixel past 2,457.6 units (radial) is 100% fog
colour, yet the main camera keeps its far plane at the tier's view distance (8,192 / 12,288 / 16,384,
`updateProjectionMatrix`, `renderingmanager.cpp:1225-1242`), and the refraction and reflection RTTs keep theirs. The
diver's frame draws the whole land, the paging chunks and the active grid for a 35 m bubble (on high, 2.3% of the
drawn disc's area is visible). The draw count under water is not measured; nothing in telemetry says when a player is
under water.

**7. The hooks exist.** Post-processing techniques can carry `flags = disable_abovewater` (skipped entirely above
water, `components/fx/parseconstants.hpp:23-24`, `PingPongCanvas::setMask`), and get `omw.isUnderwater`,
`omw.waterHeight`, `omw.eyePos`, the inverse projection and the scene depth (`omw_SamplerDepth`, OT3-962's opaque
depth copy, both renderers). Techniques go through the WG5 WGSL bake, so a new `.omwfx` runs on WebGPU too.
`PostProcessor::loadChain` already appends an internal technique outside the saved chain (OT3-1068's `edgeaa`,
`postprocessor.cpp:1023-1050` on `OpenTES3`): the same pattern serves an underwater pass.

## Community and licences

Underwater packs for OpenMW exist: "OMWFX Shaders" (`underwater_effects`, `underwater_interior_effects`), Rafael's
Shader Pack (DIVE caustics with an exponential depth falloff), zesterer's openmw-shaders (wavy underwater light),
OpenMW Water Shader Enhanced (procedural caustics), Complete Water Shaders. zesterer's is GPL-3.0 by its README (the
licences note: compatible with the repo, but we write our own); the Nexus packs' licences are not checked here and
default to no re-hosting (`licences-realism-ports.md`): **ideas only**. MGE XE's underwater shaders are GPL-2.0-only:
ideas only. Everything below is our own: Beer-Lambert absorption, a plane intersection and a procedural cellular
pattern are textbook.

## Proposal

**U1. The original's visibility back (all tiers, free, P1).** On the web path use the classic underwater range with
the time-of-day factor, whatever `use distant fog` says: full fog at `min(vd, 7168)` (102 m), 60% at the eye by day,
75% at night, the indoor factor 3 in interiors. Three times today's sight, the original's curve and its night. On
low (vd 8,192) and up the 7,168 clamp applies, so every tier sees the same.

**U2. The colour follows the light and the place (all tiers, free, P1).** `underwaterColour = vanillaMix x
lightScale x regionTint`: `vanillaMix` the original's 0.85/0.15 blend at noon Clear (41, 60, 70) as the reference
(Morrowind's teal stays the anchor); `lightScale` the sun's visibility and height from the weather (`sunFade`, as
`water.frag` already uses), floored so the midnight sea is about as bright as the night fog above it (about 0.3,
then OT3-1113's night multiplier); `regionTint` = the water note's A2 `deep` colour for the camera's place divided by
the clear-coast `deep` (so the Bitter Coast's channels go olive, Solstheim slate, cave pools murky). This is the water
note's step 6 plus the light; do them as one change.

**U3. Absorption by colour on the way down and back (mid and high, P2).** One post pass, `underwater.omwfx`, with
`flags = disable_abovewater` (costs nothing above water), first in the chain (before `adjustments` and the AA pass).
Per pixel: the world position from depth; the eye's path through water `p = min(dist, tPlane)` (`tPlane` where the
view ray meets `omw.waterHeight`, so whatever is seen through the surface is clipped at it); the pixel's depth under
the surface `h = max(waterHeight - world.z, 0)`; then
`colour = colour x exp(-k x (p + h) / 70) + inScatter x (1 - exp(-s x p / 70))`, with `k`, `s` the place's water
class (A2's table, from a small uniform set the engine updates, smoothed over 3 s like the water note's step 5) and
`inScatter` U2's colour. Red goes in the first metres, a 20 m floor is blue-green, the floor right under a diver is
brighter than the one 20 m down. With U3 on, the engine's own underwater fog is pushed out (start = end = 7,168) so
the two do not stack; with post off (`?pp=0`, the Options toggle) U1 and U2 remain. Transparent and additive geometry
(drawn after the depth copy) is attenuated at the depth behind it: bubbles and spell effects under water read a
little too faded; acceptable.

**U4. Caustics on everything under the water (high, P2).** In the same pass, for pixels with `h > 0`: a procedural
caustic pattern (two scrolled layers of cellular noise, the **same function** as the water note's A3 so the floor
looks the same from above and below) sampled at `world.xy - sunDir.xy / sunDir.z x h` (projected along the sun), times
an up-facing factor (normal from depth derivatives, `max(n.z, 0)`), times `exp(-k_g x h / 70)` (gone past about
6-8 m in clear water), times the sun's visibility (none in overcast, rain, ash, at night). The cyan `blue coast ref`
lights stay as they are: below 8 m (a quarter of them sit deeper than 11 m) they are the only light play left, which is how the
original looked; shallower they breathe under the new pattern. If the look call finds the two together too busy,
halve the refs' radius above 5 m depth rather than remove them.

**U5. Snell's window (all tiers with refraction, P3).** In `water.frag`'s `cameraPos.z < 0` branch: replace
`reflection` by U2's colour (the depths, not the sky) so the ring beyond 48.6 degrees reads dark; keep the refraction
inside the window. Optional on high: compress the refraction sample toward the window's centre (`refractedDir =
refract(viewDir, -normal, 1.333)` projected back to the screen) so the whole sky fits the window. Frame first: if 5
above is wrong (the reflection RTT shows something else from below), this item shrinks to a colour fix.

**U6. Cut what cannot be seen (all tiers, saves draws, P1).** While the camera is under water, set the main camera's
far plane (and the refraction and reflection RTTs') to the underwater fog end plus a margin (U1: 7,168 + 256; today
2,457.6 + 256), and restore it on the way up. Exact: with radial fog every fragment past the end is pure fog colour.
Also skip the reflection RTT under water when U5 is in (nothing reads it). The saving is likely most of the frame's
draws (the drawn disc shrinks to 20% of high's area with U1, 2.3% today); measure it before claiming a number.

**U7. A gentle wobble (high only, off by a setting, P3).** A 0.1-0.2% screen-space UV wobble in U3's pass
(`omw.simulationTime`), plus the existing `internal_distortion` not touched. Morrowind had none; it reads as "under
water" instantly, but some players get motion-sick: an Options checkbox, default on for high only, and never in
third person when only the camera is under. Do this last, or not at all, on the look call.

Not proposed: bubbles from the player's mouth, a split waterline lens when the camera sits on the surface (the near
plane crossing the water: one frame of either look; not worth a pass), volumetric shafts under water (the god-ray
ticket OT3-1115 can take an underwater variant later).

## How-to

Files (all on `OpenTES3`): `openmw/apps/openmw/mwrender/fogmanager.cpp` (+`.hpp`), `openmw/apps/openmw/mwworld/
weather.cpp` (`:896-913`, the underwater factor passed in), `openmw/apps/openmw/mwrender/renderingmanager.cpp`
(`:786-811`, the per-frame fog update; `updateProjectionMatrix` `:1225`), `openmw/apps/openmw/mwrender/water.cpp`
(RTT far planes, `isUnderwater` `:928`), `openmw/apps/openmw/mwrender/postprocessor.cpp` (`loadChain` `:1000-1037`),
new `openmw/files/data/shaders/underwater.omwfx` (copied into `fsroot/resources/vfs/shaders/` by the build like
`edgeaa.omwfx`), `fsroot/resources/shaders/compatibility/water.frag` and its `openmw/files/shaders/compatibility/`
mirror (U5), `openmw/files/settings-default.cfg`, `play/index.html` (switches), `wasm-build/webgpu/permutations.mjs`
and the WGSL bake (U3 to U5), `server/test/webgpu-wgsl.test.ts`, `omwfxreserved.test.ts`.

1. **U1 (fog range).** In `FogManager::configure(viewDistance, fogDepth, underwaterFog, ...)` and the interior
   overload, under `#ifdef __EMSCRIPTEN__` and a new `[Fog] web classic underwater = true`: always compute
   `mUnderwaterFogStart = min(vd, 7168) * (1 - underwaterFog)`, `mUnderwaterFogEnd = min(vd, 7168)` (the `else`
   branch's lines), `underwaterFog` = the weather's hour value outdoors, `mUnderwaterIndoorFog` indoors. Page switch
   `?uwfog=0` puts back the settings range for the A/B. Unit-testable on the host: a table of (hour, interior) to
   (start, end) against the formula.
2. **U2 (colour).** `getFogColor(true)`: `base = 0.85 x UnderwaterColor + 0.15 x fogColour` as now, times
   `max(sunVisibility x sunHeightTerm, nightFloor)` (pass the weather's sun visibility and the sun's z into
   `FogManager` each frame from `RenderingManager::update`, `nightFloor 0.3`), times `regionTint` (the water note's
   A2 map read at the camera, smoothed 3 s; 1 until A2 lands). Set the clear colour from the same value (it already
   follows `setFogColor`).
3. **U6 (far cut), after U1.** In `RenderingManager::update` where `isUnderwater` is read: on a change, set
   `mViewDistance`'s effective far to `min(viewDistance, fogEnd + 256)` and `mUpdateProjectionMatrix = true`; on the
   way up restore. The RTTs: `Refraction::apply` / `Reflection::apply` take the same far through their projection
   (they inherit the main camera's: check `InheritViewPointCallback` and the RTT projection before changing
   anything). Telemetry: add `uw=<share of frames under water>` to the client's per-minute line, so the saving and
   the time spent diving are known.
4. **U3 + U4 (post pass).** `underwater.omwfx`: `flags = disable_abovewater; hidden`; one fragment pass reading
   `omw_GetLastShader`, `omw_GetLinearDepth`, the inverse projection and view (as the SSAO note's how-to), uniforms
   `uwK`, `uwS`, `uwInScatter`, `uwCaustic` (strength 0 = off), set from C++ each frame like the edge pass's. GLSL ES
   3.00, no reserved words. `PostProcessor::loadChain`: insert it at the front (after `mInternalTechniques`) when
   `[Post Processing] web underwater = true` (default true on mid and high, false on low; `?uwpp=0`). While it is
   active, `FogManager` returns start = end = 7,168 under water (step 1's range is the fallback when it is not).
   Caustic function shared with the water note's A3 (one GLSL include, `lib/water/caustics.glsl`).
5. **U5 (surface from below).** `water.frag`, `cameraPos.z < 0`: `reflection = uwInScatter`-equivalent uniform
   (`underwaterColour`, new); keep everything else. High-only compression behind `@webSnellWindow`.
6. **U7 last,** on the look call only.
7. **Frames (a new scenario, `s12xx-underwater-look.mjs`, retail, WebGL2 and WebGPU).** Poses: Seyda Neen harbour
   dive (cell -2,-9; floor about 5-8 m; kollops and kelp), Azura's Coast open water at 20 m (a pearl kollop at 3 m and
   one at 15 m in view), a Bitter Coast channel (swamp class), Mudan Grotto (interior water), and one surface view
   from 2 m under looking up at 30 degrees (Snell's window). Hours 12, 18 and 0, Clear and Overcast. Each pose with
   `?uwfog=0&uwpp=0` (today) against the default; per frame: the mean colour of a fixed floor crop, the share of
   pixels within 3% of the fog colour (how much is "soup"), the frame time and, under `DRAWUP_QUERY`, the draw count
   (U6's saving). Pass rules: U1 frames see the 15 m kollop (today they do not), the midnight frames are darker than
   the noon ones by at least 2x in luma, the swamp frame is olive (G > B), draws under water drop by at least half.
   The maintainer's look call on the contact sheet before anything ships.

## Cost per tier

| item | low | mid | high |
|---|---|---|---|
| U1 fog range | 0 | 0 | 0 |
| U2 colour | 0 | 0 | 0 |
| U6 far cut | saves (draws; measure) | saves | saves most (16,384 far) |
| U3 absorption pass | off (U1/U2 only) | ~0.2-0.3 ms at 1080p on the reference iGPU, under water only | same |
| U4 caustics in U3 | off | off | +0.1 ms (two noise lookups, up-facing pixels only) |
| U5 Snell's window | colour only, 0 | colour only, 0 | + compression, a few ALU on water pixels |
| U7 wobble | off | off | ~0 (UV offset in U3), behind a setting |

Above water every item costs nothing (the pass is skipped by its flag; U5 is in the under-water branch). Under water
U6 pays for U3 and U4 several times over. Ship order: U1 + U2 + U6 in one bake (engine C++ only; an engine rebake,
no peer change), then U3/U4 with the scenario, then U5, then the look call on U7.
