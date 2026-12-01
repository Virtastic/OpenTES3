# Smoke and steam plumes: chimney smoke that glows at midnight, steam that never takes the sunset, columns that stand straight in an ashstorm and vanish past the active grid

Area: realism track R3 (fog, haze and air) and effects; particles on every tier. Priority: **P1** (SM1: every
retail chimney, fumarole and lava-vent plume carries a material emission of 0.65-1.0, so the smoke is lit as bright at
midnight as at noon and never takes the dusk colour; SM2: one fixed normal per system lights a plume by its
placement's yaw, not by where the sun is, and leaves most plumes unlit all afternoon; both shader-only and free),
**P2** (SM3: the plumes ignore the weather's wind; SM4: the smoke shrinks as it rises instead of spreading; SM5:
plumes disappear beyond the active grid; SM6: freeze the plumes you cannot see, OT3-1149 step 3 with the Molag Amur
numbers), **P3** (SM7: the 41 outdoor Dwemer steam stacks emit nothing; a content choice for the maintainer).
Researched 2026-12-01 (thirty-third standing agent, pass 36): code on `OpenTES3` (`782e52669`), the retail ESMs and
BSAs read with scratch readers (`gfxag/` in the scratchpad: the `mesh-cost.mjs` NIF parser with the particle,
`NiGravity`, `NiParticleGrowFade` and `NiColorData` fields, a DXT decoder, placement, region, lava and light
proximity readers; nothing in the repo), and the release 2c draw-up frames of `seyda-street` (noon, dusk and night;
`.claude/worktrees/sweep-d302fd67/wasm-build/harness-out/drawup/webgl2-seyda-street-*.png`), which happen to show a
Seyda Neen chimney's smoke at the top of the frame. No timing exists for any of this; the CPU and GPU figures are
estimates to be measured. Related: `particles-soft-fade-size-eye.md` (SP1-SP4: the fade that thins all of these),
`fire-flames-candles-torches.md` (the flame smoke), `storms-ash-blight-particles-veils.md` (the weather particles,
which do follow the wind), `water-falls-fountains-mist.md` (WF1: the same per-frame stepping), `lava-molten-glow-heat.md`
(the lava under the vents), `vegetation-wind-sway.md` (the wind value SM3 reuses), `lights-mood-negative-darkness-daylight.md`
(night readability), OT3-1149 (freeze culled particle systems), OT3-1148 (the soft-particle fixes), OT3-1070 (the
mip-less `tx_smokealpha00a`, already built in the browser by `ddefbcb03`).

## Today

### What the game places

Every model with a rising smoke or steam system (placements in the three ESMs):

| model | placements | where | emitter (speed, size, rate, live particles) | emission | texture |
|---|---|---|---|---|---|
| `x\ex_volcano_steam` (`volcano_steam`, `steam_nchuleftingth_01/02`) | 215 (194 outside: 184 Molag Amur, 7 Sheogorad, 3 Azura's Coast) | fumaroles on rock: 143 of the 194 are over 1,000 units from any lava mesh; 153 are in no light's radius | 206 +-206 u/s up, gravity +52 up, size 75, 34/s, life 1.1-1.8 s: ~50 live | **0.65** | `tx_alpha_steam00` (64x64, luma 247) |
| `x\terrain_lava_ventlg` | 97 (72 outside, 58 Molag Amur) | a lava cone (`Tx_MA_lava07`) with its own steam | 135 u/s, size 47, 26/s, 2 s: ~53 | **1.0** | `tx_smokealpha00a` (64x64, luma 173) |
| `x\terrain_lava_vent` | 48 (28 outside) | the small cone | 180 u/s, gravity +113, size 38, 22/s, 1 s: ~23 | **0.81** | same |
| `chimney_smoke02` (`active_chimney_smoke02*`) | 15 | Ebonheart 4, Dagon Fel 3, Seyda Neen 3, Gnisis 2, Caldera, Maar Gan, Khuul | 104 +-104 u/s, gravity +50, size 45, 24/s, 2 s: ~48 | **0.76** | `tx_smokealpha00a` |
| `chimney_smoke_small` (`chimney_smoke_small*`, `colony_smoke_*`) | 21 + the Raven Rock colony's | Skaal Village 9, Caldera 8 | 67 +-67 u/s, gravity +67, size 32, 30/s, 2 s: ~60 | **0.89** | same |
| `chimney_smoke_green` | 2 | Caldera (the mine) | as above | **0.95** | `tx_poison_steam` |
| `steam_lavariver` | 20 (9 outside) | over lava rivers; Akulakhan's Chamber 5 | 150 u/s, size 63, 15/s, 2 s: ~30 | 0.5 and 0.8 | `tx_particlesmoke` |
| `steam_bluegreen` | 12, all inside | Sixth House shrines, the Telvanni Council House | 113 u/s, size 40, 20/s: ~40 | 0.77 | (colour keys blue-green) |

All of them: alpha-blended (`NiAlphaProperty` 0xED: `SRC_ALPHA, ONE_MINUS_SRC_ALPHA`), no alpha test, depth write
off, one 64x64 sprite with no flipbook and no spin, and the same `NiColorData`: black at alpha 1 at birth, grey 0.5 at
alpha 0.5 after 5% of the life, white at alpha 0 at the end. `NiParticleGrowFade` grows nothing and **shrinks** the
sprite to zero over the last 0.27 s (volcano), 0.33 s (small chimney) or the whole second half (`chimney_smoke02`,
fade 1.0 of a 2 s life). The `NiBSParticleNode` flags are 0xAA, so every system is local-space (`ParticleFlag_LocalSpace`,
`nifloader.cpp:1416`). No placement is tilted (0 of 349 over 10 degrees), so "up" is up.

Red Mountain itself has 4 exterior vents and no fumaroles; the volcano's look is the blight storm. The 41 outdoor
Dwemer steam stacks (`ex_dwrv_steamstack00`, a STAT) have no particle system in the NIF and only one has a steam
placement within 400 units.

### How the engine lights a plume

- `nifloader.cpp:2695`: the particles' per-particle colour is a vertex colour, so the material's colour mode is
  `AMBIENT_AND_DIFFUSE`: the colour keys scale ambient and diffuse, **not** the emission.
- `objects.frag:244` (per-pixel lighting is forced on by the page): `lighting = vc * diffuseLight + vc * ambientLight + emission`;
  `clamp lighting = false` (`play/index.html:3419`), so the sum is not capped at 1.
- `particle.cpp:107-118`: every particle system draws with one normal, `(0.3, 0.3, 0.3)` (normalised: east-north-up),
  in the system's own space. With local-space systems that normal turns with the placement's yaw, so the sun's
  Lambert term on a plume depends on how the object was rotated in the editor, not on the view or the plume's shape.
- `particle point lighting = true` (`index.html`): lamps reach the particles; outdoors almost none do (above).

Worked through with the Clear weather's colours (`fsroot/openmw.cfg`: ambient day `137,140,160`, sunset `68,75,96`,
night `32,35,42`; sun day `255,252,238`, sunset `255,114,79`, night `59,97,176`), a mid-life particle (vertex colour
0.74) and a Lambert of 0.5:

| | lighting today (E = 0.65 / 0.76) | without the emission | today / without |
|---|---|---|---|
| Clear noon | 1.42 / 1.53 (white, over 1) | 0.77 | 1.8-2.0x |
| Clear sunset | 1.22, 1.03, 1.04 (R/B 1.17) | 0.57, 0.38, 0.39 (R/B 1.44) | 2.5-2.8x |
| Clear night | 0.83, 0.89, 1.03 / 0.94, 1.00, 1.14 | 0.18, 0.24, 0.38 | **3.7-4.2x** |
| Ashstorm day | 1.20, 0.99, 0.93 (R/B 1.28) | 0.55, 0.34, 0.28 (R/B 1.93) | 2.7-3.0x |

A plume at midnight is lit as brightly as a sunlit wall at noon (`0.54 + 0.5 = 1.04`).

The Lambert term with the fixed normal, by the page's sun path (`weather.cpp:888-891`, `match sunlight to sun`:
sunrise at +x, noon overhead and slightly south, sunset at -x; day 06:00-20:00): for an unrotated plume it is 0.46 at
sunrise, 0.64 mid-morning, 0.46 at noon, and **zero from about 15:50 to nightfall**. Over all outdoor placements with
their own yaw (approximate rotation order), mid-afternoon finds 31-41% of the plumes unlit, dusk 52-62%; all 15
`chimney_smoke02` (unrotated) are unlit from 15:50 on. Two fumaroles side by side in Molag Amur can therefore be one
lit and one dark under the same sun.

### What the frames show (s1280 `seyda-street`, release 2c, WebGL2)

A Seyda Neen chimney's smoke shows at the top edge (around x 775-810, y 0-14):

| | brightest smoke pixels | the house wall beside it (720-800, 150-220) |
|---|---|---|
| noon | 195, 210, 231 | 57, 54, 56 |
| dusk | 169, 164, 171 (R/B 0.99) | 80, 55, 52 (R/B 1.54) |
| night | **138, 148, 170** | 23, 26, 32 |

At night the smoke is the brightest thing in the frame, six times the wall's level: it glows. At dusk the wall is warm
and the smoke stays neutral grey-white.

### Wind

The plumes move only by their emitter speed and the NIF's `NiGravity` (straight up, `particle.cpp:314-331`). The
weather wind (`weather.cpp:787`: 8 x `Weather_*_Wind_Speed`, Clear 0.8, Ashstorm 6.4, Blight and Blizzard 7.2) and the
storm direction (away from Red Mountain in ash and blight storms, `weather.cpp:48-60`; +y otherwise) reach the weather
particles (`sky.cpp:581-627`) and the grass (`windSpeed` uniform), never a NIF's particles. In an ashstorm the ash
blows sideways past fumaroles whose steam rises plumb.

### Distance

Outside the active grid, activators and statics are paged (`objectpaging.cpp:60-80`) and the copy drops every
particle system and updater (`:208-211`, `:338-339`). So a plume exists only within the 3x3 active cells; at the
grid's edge it appears or disappears whole. Low's view distance (8,192) barely reaches past the grid; mid (12,288)
and high (16,384) show a Molag Amur skyline of lava cones with no steam over the far ones, and a fumarole column
(~360 units of rise plus a 75-unit sprite: 5-6 m) is 2-3 degrees tall at 8,000 units, easily seen.

### Cost today

Every loaded system is stepped and sorted each frame whether seen or not (WF1, OT3-1149). The densest 3x3 outdoors
is around cell (8, -1) in Molag Amur: **about 2,800 live particles**, from 50-odd systems (estimate: rate x mean
life); inside, Tukushapal (~370), Akulakhan's Chamber (~350) and Sotha Sil's Dome of Udok (~300). Draw cost: one
draw per system, blended, small on screen except up close.

## Findings

1. **The smoke glows.** The emission (0.65-1.0) is added after the light, untouched by time of day or weather, so the
   plumes are 3.7-4.2x too bright at night (measured: 6x the wall at night in Seyda Neen) and the sunset and ashstorm
   tints are diluted by a neutral grey (R/B 1.17 instead of 1.44 at sunset). The emission was the original's way to
   keep a black-born particle from reading black; it is not light the smoke gives off.
2. **The fixed normal lights by yaw.** One east-north-up normal in local space: lit in the morning, dark all
   afternoon and at dusk for half the plumes, and neighbours differ. Real steam is a scattering volume: brightest
   when backlit (the "silver lining", strong forward scattering), never black on the side away from the sun.
3. **No wind.** Columns stand straight in an ashstorm.
4. **Shrinks as it rises.** Real smoke and steam spread and thin as they rise (the plume widens roughly linearly with
   height); the NIFs shrink the sprite to nothing at the end, which reads as a puff being sucked back.
5. **Gone past the grid.** No far plumes.
6. **Stepped unseen.** 2,800 particles in Molag Amur's worst 3x3.
7. **Dwemer stacks are cold.** 41 outdoor stacks, no steam.

## Proposal

### SM1 (P1, free, every tier): smoke class: the emission becomes extra albedo

For the plume NIFs above (a `particle: {class: smoke}` entry per model in `files/data/meshfixes/meshfixes.yaml`, the
loader turns it into a `particleClass` shader define, How-to step 1), the fragment shader computes
`lighting = min(vec3(1.0), vc + emission) * (ambientLight + sunScatter) + vc * pointLight`, capped at `1.5`: the
emission only lifts the albedo of the black-born young puffs to white (steam's albedo is near 1), and the light does
the rest. Effect, Clear, with a mid scatter of 0.8 of the sun (SM2): noon 1.34, 1.34, 1.37 (white, as today); sunset
1.07, 0.65, 0.63 (R/B 1.70 instead of 1.17: the plume takes the sunset); night 0.31, 0.44, 0.72 (0.4-0.7x today,
moon-blue: steam still reads paler than stone under the moon, but no longer glows). Lava steam (`terrain_lava_vent*`,
`steam_lavariver`, `ex_lavasteam00`, `active_akhul_steam`) gets `class: lavasteam`: the same, plus an underglow
`emission * lavaTint * youth`, with `lavaTint = (1.0, 0.55, 0.30)` and `youth = clamp(2.0 * (1.0 - vc.g), 0.0, 1.0)`
(the colour keys run 0.5 to 1 over the life, so young puffs near the cone glow orange and the top of the column
cools to the ambient). Morrowind still: white steam over Molag Amur by day, now orange-bellied over lava at night and
dark over Seyda Neen's roofs.

### SM2 (P1, free, every tier): light a plume as a volume, not a card

In the same class path, replace the Lambert term of the sun with a view-dependent scatter that ignores the normal:
`sunScatter = sunDiffuse * min(1.6, 0.35 + 0.65 * hg(c, 0.55) / hg(0.0, 0.55))` with
`c = dot(normalize(passViewPos), normalize(sun.position.xyz))` (1 when looking toward the sun) and
`hg(c, g) = (1 - g*g) / pow(1 + g*g - 2*g*c, 1.5)` (Henyey-Greenstein, the textbook phase function used for clouds
and fog). Side-lit: 1.0 of the sun; a plume between you and the sun: 1.6 (a bright rim); the sun behind you: 0.61. No dependency on yaw, so the fumarole fields light uniformly. The fixed normal itself is vanilla's (OpenMW PR #2781 took `(0.3, 0.3, 0.3)` in model space from a
Direct3D trace of the original), so SM2 is a deliberate departure; `particles-lighting-classes-glow-census.md` GL2
widens it to every lit alpha particle. Also apply it to the falls' mist and the
weather puffs later (same define).

### SM3 (P2, CPU, every tier): the wind bends the plumes

A new `WindAffector` (`components/nifosg/particle.{hpp,cpp}`) added by the loader after the NIF's own programs for
smoke-class systems: each frame `velocity += windWorld * k * dt`, with `windWorld = stormDirection * windSpeed`
(read from a small global the render thread sets each frame, beside `SharedUniformStateUpdater::setWindSpeed`,
`renderingmanager.cpp:774`) and transformed into the system's local space as `GravityAffector` does
(`beginOperate`, `mCachedWorldDirection`). `k = 30` (units/s^2 per wind unit): Clear (0.8) drifts 24 u/s^2, a gentle
lean; Ashstorm (6.4) 192 u/s^2, about 40 degrees at mid-height of a fumarole column; Blight 7.2. Add a light
per-particle turbulence (`k * 0.15` random each 0.25 s) so a still day is not ruler-straight. Cost: one multiply-add
per particle per frame: ~2,800 in the worst 3x3, a few microseconds.

### SM4 (P2, every tier, overdraw-capped): spread, do not shrink

For smoke-class systems the loader replaces the shrink: `size = size0 * (1 + spread * age / life)` and drops the
fade-to-zero (the colour keys already take alpha to 0). `spread = 1.0` on mid and high, `0.5` on low. Average sprite
area grows about 2.3x (1.6x on low), so overdraw does; the plumes are small on screen except up close, where SP4's
near-eye fade (OT3-1148) limits it.

### SM5 (P2, mid and high): far plumes as cards

The paging copy (`objectpaging.cpp:338`) drops each particle system; for a smoke-class system, emit instead one
vertical, z-axis billboard quad into the chunk: width `2 x size`, height the system's rise (`speed x life + gravity x
life^2 / 2`, from the controller), texture the system's own sprite stretched, alpha `0.35` falling to 0 at the top, UV
V scrolled by `osg_SimulationTime` in a small `@plumeCard` vertex path (the paged copy keeps the state set and needs no
callback; the same trick as WF6), and SM1/SM2 lighting. Fade the card in over the last 1,024 units inside the active
grid's edge so the swap does not pop. Molag Amur within 16,384 units: on the order of 60-120 cards, merged by the
pager into a few draws per chunk.

### SM6 (P2, CPU, every tier): freeze plumes nobody sees

OT3-1149's step 3 (`_freeze_on_cull`-style: skip `ParticleSystemUpdater` and the programs when the system was culled
last frame, and run one catch-up step of at most 0.5 s when seen again). The Molag Amur 3x3 at (8, -1): ~2,800
particles; facing away from the field saves most of it.

### SM7 (P3, maintainer's call): steam on the Dwemer stacks

A meshfix entry adding the volcano steam emitter (scaled 0.6, rate 20) at the top of `ex_dwrv_steamstack00` (bound
top at z ~1,079 + 856 offset; read the exact cap height from the mesh): 41 outdoor plumes over the ruins. It adds
content the original did not have, so it waits for the maintainer.

## How-to

1. **Classes.** In `files/data/meshfixes/meshfixes.yaml`, add `particle: {class: smoke}` for `x\ex_volcano_steam.nif`,
   `chimney_smoke02.nif`, `chimney_smoke_small.nif`, `chimney_smoke_green.nif`, and `particle: {class: lavasteam}` for
   `x\terrain_lava_vent.nif`, `x\terrain_lava_ventlg.nif`, `steam_lavariver.nif`, `x\ex_lavasteam00.nif`,
   `f\active_akhul_steam.nif`. Parse it in `components/nif/meshfixes.cpp` beside the alpha and texture fixes; in
   `nifloader.cpp:handleParticleSystem` set a user value `particleClass` (1 or 2) on the system, which the shader
   visitor reads into a `particleClass` define beside `particle` (`shadervisitor.cpp:772`, as it reads `simpleLighting`). Test: `components-tests` reads the yaml
   and the 9 names (a pure parser test).
2. **SM1 + SM2.** In `files/shaders/compatibility/objects.frag` where both `@particle` and `@particleClass` are set:
   compute `sunScatter` with the HG term from `lcalcDiffuse(0)`/`sun.diffuse` and `sun.position`, then the
   `lighting` above (capped 1.5) and, for class 2, the lava underglow; keep `pointLighting` as is. Mirror in the
   WebGPU WGSL permutation of the object shader (the parity note lists where). Test: s1280's `seyda-street` (noon,
   dusk, night): the chimney crop (775-810, 0-14) at night falls to 0.4-0.7x of today's (138-170 now: about 55-115)
   with B/R above 1.2, at dusk R/B above 1.3, at noon still above 180; a new s1280 pose in Molag Amur at (8, -1) facing
   the fumarole field at 17:00: the plumes' mean brightness varies less than 20% across the field (today: lit and
   unlit side by side), and one at night with a lava cone: the column's lower third warmer (R/B above 1.4) than its top.
3. **SM3.** `WindAffector` in `particle.{hpp,cpp}` (copy `GravityAffector`'s `beginOperate` world-to-local caching);
   a `SceneUtil::WindState` (direction, speed) the `RenderingManager` sets each frame from `World::getWindSpeed()` and
   `WeatherManager::getStormDirection()`; the loader appends it for classes 1 and 2. Test: a gtest that one particle
   with wind (0, 6.4) gains `6.4 x 30 x dt` in +y per step in world space for a system rotated 90 degrees; frames:
   the Molag Amur pose with Ashstorm filed by `_fixedpose.mjs`'s `forceWeather` (s1280 files Clear the same way) shows the columns' tops displaced downwind by
   0.5-1x their height, and with Clear by under 0.15x.
4. **SM4.** In `GrowFadeAffector` (or a `SpreadAffector` the loader uses instead for the classes) the formula above,
   `spread` from a `[Shaders] web smoke spread` setting the page sets per tier (`0.5` low, `1.0` mid and high). Test:
   gtest on the size at age 0, 0.5 and 1; frames: the Seyda Neen chimney's plume is wider at its top than at the cap.
5. **SM5.** In `objectpaging.cpp`'s `CopyOp::operator()(const osg::Drawable*)`, when the dropped `ParticleSystem`
   carries `particleClass`, return a card geometry built from the controller's numbers (store them in the system's
   user values at load); the `@plumeCard` path in `objects.vert` scrolls V and billboards about z. Test: a frame pair
   from the Molag Amur pose looking out past the grid (mid and high): far cones show columns; a 1 s pair shows the
   card texture moved; the grid edge crossing (walk 2,048 units along the field, 8 frames) shows no plume popping
   (per-plume box brightness changes under 25% between consecutive frames).
6. **SM6.** OT3-1149 step 3 as written there; measure the Molag Amur pose's `frameMs` (s990's A/B method: the same pose, facing the field and facing away,
   with and without the freeze).
7. **SM7.** Only on the maintainer's word: a meshfix `add-emitter` entry for `x\ex_dwrv_steamstack00.nif`.

Order: SM1 and SM2 together (one shader change, free); SM3 and SM4 together (CPU, the loader); SM6 with OT3-1149;
SM5 after SM1/SM2 so the cards light the same; SM7 last.

**Cost per tier.**

| | low | mid | high |
|---|---|---|---|
| SM1 + SM2 | ~15 ALU per plume pixel (a pow and a few madds): unmeasurable outside close-ups | same | same |
| SM3 | one madd per particle per frame: ~2,800 at worst, a few µs | same | same |
| SM4 | spread 0.5: ~1.6x the plumes' fill | spread 1.0: ~2.3x the plumes' fill (est. under 0.1 ms at 1080p in Molag Amur, to measure) | same |
| SM5 | off (the view distance barely passes the grid) | ~60-120 cards in Molag Amur, a few merged draws, under 0.05 ms | same, a little further |
| SM6 | **saves** up to ~0.2-0.5 ms CPU a frame in Molag Amur facing away (estimate) | same | same |
| SM7 | +41 systems' worth of particles where stacks stand (~2,000 at most in one 3x3 of ruins); with SM6 only seen ones cost | same | same |

Memory: none worth counting (a few hundred bytes of class data; SM5's cards are 4 vertices each). Download: none.
**Needs:** an engine rebake (C++, shaders, the yaml, the WebGPU permutation); no peer rebuild (the peer draws nothing,
and the classes change no simulation the server sees). Licences: the numbers are measurements of the player's own
retail files; nothing is shipped. The Henyey-Greenstein phase function is textbook (1941); plume spread is basic
plume physics. Community mods seen: "Subtle Smoke" (wazabear, Nexus 47341: calmer smoke meshes; no licence stated)
and "OpenMW Dynamic Ambient Visual Effects" (taitechnic: Lua-placed candle smoke and others; no licence stated):
neither is needed, nor re-hostable without the authors' permission.
