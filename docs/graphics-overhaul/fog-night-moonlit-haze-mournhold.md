# Night haze under the moons, and Mournhold's fog: two edge cases of the exterior fog plan

Area: realism track R3 (aerial perspective) and R8 (night sky). Priority: **P2** (NH1, Q1), **P3** (Q2). Extends
`fog-exterior-aerial-weather.md` (E1 height haze, E3 haze in the horizon colour) and `night-sky-moons-stars.md` (N1
moonlight, N6 night horizon lift). Researched 2026-12-01 (tenth standing agent, pass 13): engine code (fog, weather,
scene, water), the weather and moon fallbacks in `fsroot/openmw.cfg`, the ESMs' `CELL` and `REGN` records, and s992's
23:00 Clear frames (`~/opentes3-work/logs/s992early-88b3e8a1-evidence/webgpu-walk/`). Related tickets: OT3-1119,
OT3-1115, OT3-1141, OT3-1142, OT3-1104, OT3-1113.

## Part 1: what the haze does at night

**Today (code and data).** At night every clear-sky weather's fog colour is its night sky colour: Clear, Cloudy
`9, 10, 11`; Overcast `19, 22, 25`; Foggy `19, 24, 29`. The night light is the weather's "Sun Night Color" (Clear
`59, 97, 176`) plus the night ambient (Clear `32, 35, 42`). The fog depths for Clear, Cloudy, Overcast and Rain are the
same by night and by day (0.69, 0.72, 0.70, 0.8), so the air is as hazy at night: correct, the air does not change.

**Measured (s992, 23:00, Clear, WebGL2, `region-south`):** the land near the player averages `23, 30, 28` (luma 28),
the sky above the treeline `13-18` grey. So the lit land is about 2x the sky's brightness. Fitting an albedo to that
frame (`0.31, 0.29, 0.17`, normal facing the light at 0.7) gives the land under each light level; the haze is E1's at
4,096 / 8,192 / 12,288 units (10%, 22%, 32% in Clear):

| night | land (N1 light) | horizon | far land at 4,096 / 8,192 / 12,288 | far land / horizon luma |
|---|---|---|---|---|
| moonless (N1 0.55) | 17, 21, 19 | 9, 10, 11 | 16,20,18 / 15,19,17 / 15,18,16 | 1.9 / 1.8 / 1.7 |
| quarter moon | 19, 23, 21 | 9, 10, 11 | 18,22,20 / 17,20,19 / 16,19,18 | 2.1 / 2.0 / 1.9 |
| full Masser | 23, 30, 28 | 9, 10, 11 | 22,28,26 / 20,26,24 / 19,24,23 | 2.7 / 2.5 / 2.3 |

Two things follow:

1. **By night the haze darkens the far land** (the fog colour is below every lit surface), by day it brightens it.
   That is right in both cases, as long as the haze colour is the sky's horizon colour (E3): far ridges fade into the
   sky behind them.
2. **The moonlit night sky stays black while the moonlit land is 2.5x brighter.** In life, under a full moon the sky
   near the horizon is about as bright as the moonlit ground (full-moon sky 18-19 mag/arcsec2, around 0.005-0.01
   cd/m2; ground of albedo 0.15 under 0.2 lux about 0.01 cd/m2), and on a moonless night the sky is brighter than the
   land (natural sky about 1.7e-4 cd/m2, ground under starlight and airglow about 1e-4): that is why night skylines
   are silhouettes. Morrowind's night has the land brighter than the sky in every case; the moon makes the gap wider,
   where in life it closes it. The skyline reads as "blue land on black", the day-for-night look.

**NH1 (P2). The night horizon takes the moonlight.** Under N1, the horizon end of S1's sky curve (and with it E3's
haze colour) becomes `fogNight + moonIndex * k * sunNightColour`, `k = 0.12`, `moonIndex` N1's index (Masser's lit
fraction times alpha plus Secunda's weighted share, clamped to 1). The zenith keeps the weather's night sky colour, so
stars stay on black overhead. With N6's 2% night horizon lift (`+5` levels) under it:

| night | horizon (NH1 + N6) | far land at 4,096 / 8,192 / 12,288 | far land / horizon luma |
|---|---|---|---|
| moonless | 14, 15, 16 | 17,20,18 / 16,20,18 / 16,19,18 | 1.3 / 1.3 / 1.2 |
| quarter moon | 16, 18, 21 | 18,23,21 / 18,22,21 / 18,22,21 | 1.2 / 1.2 / 1.2 |
| full Masser | 21, 27, 37 | 23,30,29 / 23,29,30 / 22,29,31 | 1.07 / 1.06 / 1.06 |

A full Masser night now has a deep blue horizon band the land fades into; a moonless night keeps the land just above
the sky (playability, OT3-1113, wins over a true silhouette: a land darker than the sky would need N1's floor under 0.3).
The colour is Bethesda's own night light, so the palette stays Morrowind's. `k` at 0.2 turns the horizon into a false
dusk (`26, 34, 51`, brighter than the land: ratio 0.87), so 0.12 is the cap. Weathers without a glare view (Overcast, Rain, ash, blight,
snow) cover the moons: `moonIndex` times the weather's glare view, so they keep their flat night horizon.

**NH2 (P3). Overcast nights glow from below.** Not proposed now: town light on low cloud is real but needs a town
mask; noted for the light-pollution idea in `windows-daylight-night-glow.md` W4 (a lit town could add 2-3 levels to
the horizon toward it). Left as an idea.

**Banding:** every value above is between 9 and 37 of 255: the dark range where 8-bit gradients band. NH1 ships after
OT3-1104's dither, or the new horizon band shows its steps.

## Part 2: the quasi-exteriors (Mournhold)

**What they are (ESM read):** of the 1,328 interiors in the three ESMs, exactly **five** carry the "behave like
exterior" flag (`CELL` `DATA` flag `0x80`), all Tribunal's Mournhold: Godsreach (282 references), Great Bazaar (315),
Plaza Brindisi Dorom (187), Temple Courtyard (302) and the Royal Palace Courtyard (126). The Vivec cantons' tops are
true exteriors; Sotha Sil's Clockwork City is a set of plain interiors. None has an `AMBI` record; all have the
water flag (Great Bazaar `WHGT 0`, the others no height). Region: "Mournhold Region", weather Clear 25, Cloudy 35,
Foggy 5, Overcast 20, Rain 10, Thunderstorm 5 (no ash, no blight). Their references span 4,100 (the Palace
Courtyard) to 17,900 units (the Temple Courtyard's diagonal), floors at z about 50-200 (the Palace Courtyard 3,700).

**Which path they take on the web (code read):**

- **Fog: the weather's land fog, every frame.** `World::updateWeather` passes `isExterior || isQuasiExterior`
  (`worldimp.cpp:3491`), so `WeatherManager::update` runs in full and calls the weather overload of
  `RenderingManager::configureFog` (`weather.cpp:912`) after the cell's own interior configure at load
  (`scene.cpp:1434`). The interior note's F1 (`distant interior fog end = 7168`) does not reach Mournhold, and does
  not need to.
- **Sky, sun and shadows: exterior.** `World::adjustSky` (`worldimp.cpp:189`) turns the sky on, and with it
  `ShadowManager::enableOutdoorMode`; the sun, its direction (N1 applies) and the weather's ambient replace the
  cell's (`configureAmbient` and its 0.25 floor are skipped, `scene.cpp:747`, `renderingmanager.cpp:553`); wind and
  storms are on (`worldimp.cpp:2562-2578`), so the vegetation sway note's wind and OT3-1148's rain occlusion (the
  Great Bazaar's arcades) apply.
- **Water: interior.** `Water::changeCell` (`water.cpp:857`) tests `isExterior()` only, so a Mournhold pool's
  reflection runs in interior mode (no sky in it) while the sky is on above. Whether any water surface is visible in
  the five cells is not settled by the records (the plane is at 0 under floors at 20-200); a frame decides.
- **No terrain.** The land haze E1 meets only buildings, at city distances.

**What E1 would do there as written:** E1's density term is normalised to Vvardenfell's median land height (1,300
units): `rho = exp(-(zc - 1300) / H)`. Mournhold's eye is at about 250, so `rho = exp(1050 / 1800) = 1.8`: in Clear,
18% haze at 4,096 and 36% at 8,192, more than any Vvardenfell town. The far end of the Temple Courtyard would sit in
a grey veil on a clear day. The Palace Courtyard (eye at 3,800) would get `rho = 0.25`: no haze at all.

**Q1 (P2). Quasi-exteriors use a flat haze.** In E1, when the cell is a quasi-exterior, `rho = 1` (no height term:
a city floor, no valleys): Clear 10% at 4,096, 22% at 8,192, the same as a typical Vvardenfell view. One branch at
fog configuration (`World::isCellQuasiExterior()` is already there), not in the shader: the uniform `aerialHeight` set
to 0 means "flat".

**Q2 (P3). Mournhold's water takes the exterior reflection.** `Water::changeCell` tests
`isExterior() || isQuasiExterior()` so a visible pool reflects the sky that is drawn above it. Only if the frame in
step 4 below shows a water surface; otherwise nothing.

## How-to

Files: `apps/openmw/mwworld/weather.cpp` (N1's `moonIndex`, already planned there), `apps/openmw/mwrender/sky.cpp`
and the S1 horizon function (`files/shaders/lib/sky/horizon.glsl`, the file E3 creates), `apps/openmw/mwrender/fogmanager.cpp`
(E1's uniforms), `apps/openmw/mwrender/renderingmanager.cpp`, `apps/openmw/mwrender/water.cpp`, the WebGPU mirror in
`wasm-build/webgpu/` (`permutations.mjs`, the sky program).

1. **NH1, the colour (CPU).** In `WeatherManager::update`, after N1 computes `moonIndex` and before
   `mRendering.getSkyManager()->setWeather(mResult)`, set
   `mResult.mNightHorizon = mResult.mFogColor + mResult.mSunColor * (0.12f * moonIndex * mResult.mGlareView * nightFade)`
   where `nightFade` is the sky's existing night factor (0 by day, 1 from an hour after sunset), so the term never acts
   by day. `SkyManager::setWeather` passes it to the S1 uniform `skyHorizonColor` instead of `mFogColor` at night;
   `FogManager` takes the same value for E3's haze colour. Add a fallback key `Weather_Night_Horizon_Moon_Share`
   (default 0.12) so an operator can tune it.
2. **NH1, the shader:** none beyond S1/E3: both already read the horizon colour uniform. Ship after OT3-1104 (dither),
   N1, S1 and E3; NH1 is their night term.
3. **Q1:** in the weather overload of `FogManager::configure` (E1's uniforms), take `bool flatHaze` (from
   `World::isCellQuasiExterior()`, passed through `RenderingManager::configureFog`) and set `aerialHeight = 0`; in
   E1's shader block, `rho = aerialHeight > 0.0 ? <the closed form> : 1.0`. Host test: extend E1's planned webfog test
   with a quasi-exterior case (rho 1 for any camera height).
4. **Q2:** `water.cpp:857`: `bool isInterior = !store->getCell()->isExterior() && !store->getCell()->isQuasiExterior();`
   only after a frame shows water: add a `mournhold-bazaar` pose to s1280's draw-up list (`wasm-build/drawup.mjs`;
   a still in the Great Bazaar and one in Godsreach looking along its length, hour 12, Clear) and look.
5. **Test:** s992's night walk at 23:00 in Clear with Masser full and with no moon (pick the in-game day with N1's
   moon model; the night note's 96-night table gives the days), and s1280's `isles-fields` at 23:00. **Pass:** on a
   full-Masser night the 16-pixel band of sky just above the far land is within 1.3x of the land's luma (today about
   2.5x), and the zenith is unchanged (within 1 level); on a moonless night the horizon band is unchanged by NH1 (N6
   only, about 5 levels over today); in Overcast at 23:00 nothing changes. Mournhold: the Godsreach still at 12:00 Clear shows the far end at
   15-30% haze (Q1), not 35% or more.

**Cost per tier:** NH1: a few CPU operations per frame, no GPU cost beyond S1/E3 (every tier where S1 runs). Q1: one
branch at fog configuration, and the shader's `rho` becomes a select (nothing measurable). Q2: one condition at cell
change. Download none. Licences: none (Bethesda's own colours, textbook sky brightness figures). **Needs:** an engine
rebake (C++ and the sky/fog shaders, both renderers), with S1/E3; no peer rebuild.
