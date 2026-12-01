# Fog, view distance and the vista edge

Area: lighting/sky. Tickets: OT3-958 (fog reference 24576), OT3-917 (fog per tier, clipped to the
view distance), OT3-212/978/986 (dynamic view distance), OT3-1008 (vdpin). Priority: **P2**
(distant-land haze colour and an aerial-perspective tint), **P3** (anything else: the current
setup is sound).

## Current state

- **View distance** by tier: 8192 / 12288 / 16384 units (low/mid/high; `?vd=N`), `distant terrain
  = true` (the quadtree land to the view distance), `small feature culling pixel size = 3`.
  Upstream's default viewing distance is 7168 with distant terrain off.
- **Dynamic view distance** (`openmw/files/data/scripts/mp/viewdistctl.lua`): the tier's distance
  is the ceiling, the floor is max(4096, ceiling/2); it steps down only when the trimmed-mean frame
  time is over 22 ms (20 ms target + 10%, OT3-978) and climbs back with a learned cost per step.
- **Fog:** `radial fog = true`; `use distant fog = true`, `distant land fog start/end` = 18432 /
  24576 for every tier (OT3-958, the middle of the web's old 16384 and upstream's 40960); the engine
  clips the pair to the live view distance (`openmw/apps/openmw/mwrender/webfog.hpp`,
  `fogmanager.cpp`) so the vista edge always ends in fog; each weather scales it (Foggy ends at 3441
  units, ~48 m; Ashstorm 2458; Blight 1966; Blizzard 1180). `sky blending = true`, start 0.9.
- **Look:** Clear at noon reads as a light haze over the last quarter of the vista
  (`~/opentes3-work/logs/wg-1d7e11cf-evidence/s989/seyda-neen/webgl2-coast.png`): the far
  shore fades toward the sky colour, as in vanilla with a longer reach. Settled and tested
  (`server/test/webgfxsettings.test.ts`).

## Improvement 1 (P2): aerial perspective, not just fog

Fog today is one colour (the weather's fog colour) blended by distance. Distant land in Morrowind's
skies reads better with a slight shift toward the *sky's horizon colour* and a loss of saturation
before full fog (the far Ascadian Isles hills turn blue-grey, the Ashlands brown). A two-term fog in
`fog.glsl` (a desaturation and a horizon-tint term over the 0.5-0.75 range of the vista, then the
existing fog) gives depth to the 16384-unit vista the web draws and upstream does not. Purely shader,
both renderers via the WG5 bake. **Cost:** 2-3 days + s990 A/B per weather. Frame time: negligible.
**Risk:** look only (maintainer's call). **Needs:** engine rebake. **Licence:** none.

## Improvement 2 (P3): longer vistas on strong clients

Upstream players run 40960+ with object paging; the web's 16384 ceiling is set by CPU (draw calls)
and memory (the streamed land and paging chunks). Once the draw-call work in
`perf-cpu-draw-calls.md` lands, a "very high" tier (24576, fog end unchanged at the reference) could
show Red Mountain from Balmora. Gate it on the dynamic controller and memory (`perf-memory.md`).

## Do not change

The fog reference is decided (OT3-958); the dynamic controller's band is decided (OT3-978). Keep
both unless an A/B shows a reason.
