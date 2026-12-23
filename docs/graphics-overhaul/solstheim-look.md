# Solstheim look check: snow, blizzard, sea ice, sky and Skaal lights (pass 187)

Priority: **P3** (one look defect, OT3-1651), otherwise a status page. Researched 2026-12-04 while the maintainer
plays on Solstheim, from the code (`mwrender/sky.cpp`, `precipitationocclusion.cpp`, `shadervisitor.cpp`), the
settings (`settings-default.cfg`, the web block in `play/index.html`), the fallback table in `fsroot/openmw.cfg`
and Bloodmoon.bsa (`snow.nif`, `blizzard.nif` and their textures, read with a scratch reader outside the repo).
**No harness frame of Solstheim exists** (`~/opentes3-work/logs` has only Raven Rock quest logs: s456, s462, s465,
s1220, s1341; none of them saves a picture), so nothing here is measured on screen. Builds on
`archive/snow-ice-solstheim.md` (SN1-SN4: terrain/ice materials and the clear-noon clipping) and
`archive/storms-ash-blight-particles-veils.md` (AS1-AS7), and does not repeat them.

## What we have

| subject | state in our build | against vanilla / upstream OpenMW |
|---|---|---|
| Snow/Blizzard weather tables | all 40 `Weather_Snow_*` and 27 `Weather_Blizzard_*` fallbacks are in `fsroot/openmw.cfg` (identical to `openmw.cfg.local`, 547 lines each) | same |
| `meshes/snow.nif` | Bloodmoon.bsa only; 1 `NiRotatingParticles`, **2,000 particles**, speed 60, `Tx_BM_Snowflakes_01` (256x256 DXT3, **no mips**) | same mesh; OT3-1070 already built the missing chain for this texture |
| `meshes/blizzard.nif` | Bloodmoon.bsa only; 2 systems, **2,000 + 600 particles**, speeds 210/300, `Tx_BM_Snowflakes_01` + `Tx_BM_Blizzard_01` (64x64 uncompressed, no mips) | same; rotated to the storm direction (`sky.cpp:559`) as upstream |
| Camera travel | snow gets the `WrapAroundOperator` (`sky.cpp:731`); **blizzard does not**, so its flakes ride with the eye | same as upstream; look improvement filed as **OT3-1651** |
| Snow under roofs | `weather particle occlusion = false` (default, not overridden on the web), so snow falls through Skaal porches and Raven Rock awnings, as rain does | same as vanilla; covered by **OT3-1148** (and OT3-1014 fixed the web depth-texture bug that made occlusion a no-op) |
| Snow ripples on water | `Weather_Snow_Ripples,0` (retail value) | same |
| Sky | **Corrected in pass 332: both names in our cfg were in no archive, so the clouds were magenta (OT3-2652), and the blizzard had no sound (OT3-2656); both are fixed for the bake of 23 December, not seen yet.** Now `Tx_BM_Sky_Snow` and `Tx_BM_Sky_Blizzard` (1 MB uncompressed, mips built at run time); the cloud layers lack anisotropy | see `clouds-filtering-repetition-detail.md` C1 (OT3-1292) |
| Aurora | none: Morrowind/Bloodmoon have no aurora; the night sky is the shared stars/nebulae (`night-sky-moons-stars.md`). Adding one would be new art, a maintainer look call; not proposed | same |
| Snow terrain tiling and clipping | SN1-SN3 (OT3-1317, OT3-1323, OT3-1330) | open |
| Sea ice at the coast | 948 `terrain_bm_icelayer_01` sheets sit at sea level; matte like rock (SN3). Possible z-fight with the water plane at grazing angles **unchecked** (no frame): first thing to look at in a Felsaad Coast pose | unknown |
| Skaal Village at night | lamps and window panes (`tx_S_windowpane`) follow the general light path: `max lights = 32`, `maximum light distance = 8192`; window glow is `windows-daylight-night-glow.md`; chimney smoke `smoke-steam-plumes-lit-wind-distance.md` (Skaal has 9 of the 21 small chimneys) | same light limits as the rest of the game |

## Cost of the snow and the blizzard (estimates, not measured)

- **Draw calls:** one per particle system: snow 1, blizzard 2. Negligible against the scene.
- **CPU (the web is CPU-bound, one thread):** osgParticle updates every particle every frame (program operators,
  then the vertex arrays are rebuilt and uploaded). Blizzard: 2,600 quads, about 15,600 vertices, about 0.5 MB of
  buffer upload a frame; estimated 0.3-0.8 ms on a mid laptop, the same order on WebGL2 and WebGPU (both pay the
  rebuild; WebGPU's `writeBuffer` is a copy, WebGL2's `bufferData` may orphan). Snow is about 3/4 of that.
- **GPU overdraw:** flakes are small (a few pixels at distance), alpha-blended, depth test on, no depth write.
  Overdraw only matters for the flakes within a few metres of the eye; with 2,600 particles spread over the storm
  volume few are that close, so the fill cost on an integrated GPU should be well under 1 ms at 1080p. The bigger
  cost in a blizzard is the opposite: fog depth 2.8-3.0 hides the land, so the frame is cheaper than clear weather.
- **To measure (cheap, no code):** in a running build, `?` toggling is not available, so compare the `[telemetry]`
  `frameMs` of the same Moesring pose in Clear and Blizzard (`ToggleWeather`/`ChangeWeather` from the console in a
  test session). If the difference passes 1 ms on the low tier, halve the blizzard's particle count on that tier
  (`ps->setMaximumParticles` or skip every second particle in the setup loop at `sky.cpp:735`).

## Cheap improvements

1. **OT3-1651 (P3):** wrap-around for the blizzard too. One line in the `occlusionEnabledForEffect` condition (or a
   separate wrap flag so blizzard does not also get occlusion until OT3-1148 decides it). About 0.05 ms CPU.
2. **OT3-1148 when it lands:** include `weatherblizzard` in the occlusion set (as AS5 says for the ash grit), so the
   Skaal longhouse porches and Raven Rock's covered walks stay dry.
3. **A Solstheim pose in `drawup.mjs`** (Raven Rock shore over the sea ice, noon and 23:00; Moesring in Blizzard)
   is the prerequisite for every item here and for SN1-SN3: it answers the ice/water z-fight question and gives
   the particle cost numbers. It is listed in SN1's test already; it has not been added.

## Defects found

- **OT3-1651** (Backlog, P3, child of OT3-1065): blizzard flakes ride with the camera. Faithful to vanilla and
  upstream, so a look improvement rather than a regression.
- No missing data: the snow/blizzard meshes, textures and weather fallbacks are all present for the web client
  (Bloodmoon.bsa is in the fallback-archive list in `play/index.html`).
- Nothing found that is broken by the browser or by multiplayer in the Solstheim weather path.

**Pass 189:** the diff is ready: `~/opentes3-work/gfx-diffs-combined/look-OT3-1651.diff` (`?blizzardwrap=1`, off by default; look-calls.md).

## The Solstheim frames: s1280 poses (pass 188, OT3-1651)

Pass 187 found no Solstheim screenshot on record. Three opt-in places now sit in the draw-up
(`wasm-build/drawup.mjs` `SOLSTHEIM_PLACES`). The default pass never visits them; they run only
when `DRAWUP_PLACES` names them. Spots come from the Bloodmoon.esm LAND heights and refs
(`server/tools/esm-reader.mjs`); `snapto:` traces down, so z is only a start height.

| pose | cell, region | spot, view | question |
|---|---|---|---|
| `solstheim-ravenrock-shore` | -25,19 Hirstaang Forest | -197000,157400 (land 376 u), yaw 180, south over the inlet to the open sea | water, shore, sea-ice flicker at noon and at night |
| `solstheim-moesring-blizzard` | -25,25 Moesring Mountains | -197200,209300 (land 1616 u), yaw -90, west over the ice field | Blizzard forced (index 9): blizzard.nif particles, fog, frame cost |
| `solstheim-skaal` | -20,25 Felsaad Coast | -159500,212400 (land 2968 u), yaw 23.6 to Ex_S_MainHall | snow roofs; window lights at night |

The hour block forces Clear in every region except Moesring, which gets Blizzard
(`regionWeathers`), and each segment waits for the sky to reach its place's weather
(`placeWeather`). The pin is `server/test/drawup.test.ts` (OT3-1651 test).

To run only these after the hotfix 11 bake (the coordinator runs it; TEST_HOOKS engine, retail data):

```
MEASURE_ON=1 SCENARIOS="s1280" \
  DRAWUP_PLACES=solstheim-ravenrock-shore,solstheim-moesring-blizzard,solstheim-skaal \
  DRAWUP_HOURS=noon,night HARNESS_RENDERER=both \
  ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 bash ci/jenkins/run-harness.sh
```

That gives 6 segments per renderer (3 places x noon/night). The output is
`harness-out/drawup/drawup.html`, and the stills are `<renderer>-solstheim-*-{noon,night}.png`.
Things to check: whether the night shore still flickers, the Blizzard frame time against the
Clear Skaal frame, and whether the Skaal windows are lit at 23:00. Not run yet.
