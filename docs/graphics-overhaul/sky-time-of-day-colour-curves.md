# Dawn and dusk: the time-of-day colour curves are straight lines between four keys, in gamma space

Pass 49, 2026-12-04. Run-free, read-only: `openmw/apps/openmw/mwworld/weather.cpp` and `weather.hpp`,
`openmw/files/openmw.cfg` (the `Weather_*` fallbacks, the same values as the retail `Morrowind.ini`), the
server's clock rules (`server/src/config.ts` `restSky`/`restClock`) and the client clock writer
(`openmw/files/data/scripts/mp/world.lua`). Not covered by an earlier note: `archive/sky-scattering-from-weather-colours.md`
is about the sky dome's shape, `archive/weather-overcast-light-cloud-shadows.md` about weather changes; neither
reads how the colours move through the day.

Priority: **P2** (TD1), **P3** (TD2 LOOK CALL, TD3, TD4). Engine (C++) only, a rebake, no assets, no licence question.
All four are free at run time (a few float operations once a frame on the CPU, nothing on the GPU).

## What we have now

- Every time-of-day colour (sky, fog, ambient, sun) and the underwater fog distance goes through
  `TimeOfDayInterpolator<T>::getValue` (`weather.cpp:65`). It has four keys (sunrise, day, sunset, night) and
  moves between them with `lerp` (`weather.cpp:38-46`): **linear in the hour and linear in the 8-bit sRGB
  values** the ini gives.
- The hours come from the fallbacks: sunrise 6:00 + 2 h, sunset 18:00 + 2 h, and each channel has its own
  pre/post window (`openmw.cfg:238-253`). For Clear weather that gives:

  | channel | dawn window (peak) | dusk window (peak) |
  |---|---|---|
  | sky | 5:30-9:00 (7:15) | 16:30-20:30 (18:30) |
  | fog | 5:30-9:00 (7:15) | 16:00-21:00 (18:30) |
  | ambient | 5:30-10:00 (7:45) | 17:00-21:15 (19:07) |
  | sun | 6:00-8:00 (7:00) | 17:00-21:15 (19:07) |

  The staggering is vanilla and good (the sky turns before the light on the ground does); keep it.
- Each window is two straight segments, night -> key -> day. The colour's rate of change jumps at every
  window edge and at every peak: the light changes at a constant speed, then stops dead (for example the sun
  colour at 8:00, the ambient at 10:00). At the default time scale (30) a 2 h segment is 4 real minutes, so
  the stop is slow, but in a time-lapse (waiting, the harness's s990 stills, players standing at a vista)
  it reads as a "click" in the light. Vanilla does the same; MGE XE and the OpenMW community's sky shaders
  smooth it.
- Mixing in sRGB makes the middle of a dusk too dark and muddy. Worked midpoints (the `Weather_Clear_*` keys):

  | blend | sRGB lerp (now) | linear-light lerp |
  |---|---|---|
  | sun, sunset -> night | 157,106,128 | 191,106,139 |
  | fog, sunset -> night | 132,100,84 | 188,138,115 |
  | sun, sunrise -> day | 248,206,178 | 249,212,191 |

  The fog at 19:45 is a brown-grey (132,100,84) where the keys say orange going to night: that is the
  "dusk goes brown" look players notice on the horizon. Dawn barely differs (its keys are close).
- The sun disc is hidden or shown with `setVisible` at 20:00 and 6:00 (`weather.cpp:857`); only the glare
  has a fade (`glareFade`). The disc sits at the horizon at those hours, so the pop is usually behind terrain
  or fog, but it shows over the sea (Seyda Neen, Ebonheart, Sadrith Mora docks).
- Weather changes blend the two weathers' already-interpolated colours with `mTransitionFactor`, again in
  sRGB (`weather.cpp` `calculateTransitionResult`).
- Multiplayer: the drawn sky is the shared clock (`restSky = 'shared'`, whole days only), so every player sees
  the same dusk. The client writes the clock from the server (`world.lua:228`); a correction of a few minutes
  steps every colour by that much at once. Small today, but anything that makes the curves steeper (more keys,
  TD4) makes a correction step more visible.

## The improvement

- **TD1 (P2): ease each segment.** Replace the factor with `smoothstep(0, 1, factor)` inside `getValue`
  (both halves of both windows). The keys stay exact at their hours, so it is still the vanilla palette and
  timing; only the slope kinks go. About 10 lines in `weather.cpp`, plus a unit test in
  `openmw/apps/openmw_tests` that checks the four keys are unchanged and
  the slope is 0 at each edge. Not a LOOK CALL in the usual sense (no colour changes at the keys), but judge it
  on an s990 time-lapse.
- **TD2 (P3, LOOK CALL): mix in linear light.** In `lerp(Vec4f)` for colours (and in the weather transition),
  convert to linear, mix, convert back. The midpoints above get brighter and keep their hue; dusk keeps its
  orange longer and night arrives later in the middle of the window. That is a visible change to the
  vanilla feel, so it is the maintainer's call; offer it beside OT3-1110's tone curve, which changes the same
  frames. Behind a setting (`[Weather] linear colour blend`, default off until judged).
- **TD3 (P3): fade the sun disc** over 15 game minutes at 6:00 and 20:00 through the sun's existing alpha
  uniform instead of `setVisible`. Small; check it against the sunglare work already approved (decisions
  2026-11-30).
- **TD4 (P3, optional): a fifth key** ("golden hour", between sunset and day) is what modern skies do, but the
  retail ini has no such key and mods would not set it. Only worth it together with OT3-1141's sky scattering;
  noted, not proposed.

## Cost and risk

- Frame time: none measurable (a few dozen float operations a frame). On for every tier by `perf-budget.md`
  (zero-cost); TD2 stays off by default until the look call.
- Browser: none. Both renderers take the same uniforms.
- Multiplayer: deterministic from the shared clock, so every client agrees. The server never reads these
  colours. TD1 slightly hides a small clock correction (the slope near the keys is lower), TD2 does not change it.
- Mods: weather mods set the four keys in the ini; TD1 and TD2 keep the keys, so they still work. Lua's
  `TimeOfDayInterpolator` bindings (`weatherbindings.cpp`) read and set keys only, unaffected.
- Proof: s990 stills at 5:30, 6:30, 7:00, 7:30, 8:00, 17:00, 18:30, 19:30, 20:00, 21:00 at Seyda Neen (sea
  horizon) and Balmora, before and after, same bake; and a time-lapse (wait 1 h steps) for the kinks.
- Rebake: the engine. No peer change, no assets.

Ticket: OT3-1515 (Backlog, child of OT3-1065).

## Implementation spec (pass 55, INDEX rank 5)

Read again on 2026-12-04 (pass 55). Rank 5 has three parts; two already exist in code:

- **OT3-1104 (dither): shipped.** `2167297cd`: `lib/util/dither.glsl` (`omw_dither`, half an 8-bit step) is added
  before the scene write in objects/terrain/groundcover/bs default/water/sky `.frag` and in the gamma pass; on by
  default, `?dither=0` is the A/B base (`play/index.html` ~3443, `[Shaders] web scene dither`). Only proof is left:
  s1280 run D (pass 54) reads it.
- **OT3-1110 (RGBA16F + shoulder): first step in, OFF.** `6ee20c692`: `postprocessor.cpp:639-648` switches
  `Tex_Scene` to `GL_RGBA16F_ARB`/`GL_HALF_FLOAT` when `WebScene::floatSceneActive()`; page knobs `?floatscene=1`,
  `?white=F` (`play/index.html` ~3563). Left: (a) WebGPU mirror (scene format in `wgpu_scene.cpp`'s target and
  the baked adjustments module), (b) the default per tier, which is a LOOK CALL plus s989 cost (budget: mid/high
  only; low stays RGBA8). No new spec needed beyond running s990 A/B `?floatscene=0/1` (coordinator).
- **OT3-1515 (time-of-day curves): TD1 + TD3 are a ready patch (pass 115): `~/opentes3-work/gfx-diffs-combined/rank5-tod.diff`,
  `[Game] web ease time of day` (default on), `?todease=0`. TD2 stays out (look call). Spec below; TD3 corrected below.**

### TD1: smoothstep the segments (P2, on by default, zero cost)

- File: `openmw/apps/openmw/mwworld/weather.cpp`.
  - Anonymous namespace (`:36-45`): add `float ease(float f) { f = std::clamp(f, 0.f, 1.f); return f * f * (3.f - 2.f * f); }`
    and a file-static `bool sEaseTimeOfDay` (set once from the setting below in `WeatherManager`'s constructor, `:~600`).
  - `TimeOfDayInterpolator<T>::getValue` (`:65-133`): the four `return lerp(..., factor)` calls (`:89, :98, :120, :129`)
    become `lerp(..., sEaseTimeOfDay ? ease(factor) : factor)`. Keys stay exact (ease(0)=0, ease(1)=1); slope at
    every edge and peak becomes 0. This covers sky, fog, ambient, sun colours, the land fog depth and the underwater
    fog (all go through `getValue`).
  - Do **not** ease `calculateTransitionResult` (`:1354`): weather transitions are a different clock (real seconds).
- Rollback switch: `[Weather] web ease time of day = true` (new `SettingValue<bool>` in
  `components/settings/categories/game.hpp` or a `weather` block, plus `files/settings-default.cfg`); page knob
  `?todease=0` in the `play/index.html` settings block next to `?dither=`. Default true on every tier (zero cost by
  `~/opentes3-work/perf-budget.md`).
- Test: `openmw/apps/openmw_tests/mwworld/testweather.cpp` (exists, moon tests only). Add
  `TimeOfDayInterpolatorEase`: a `TimeOfDaySettings` with the vanilla hours (6/8/18/20, Clear's pre/post values),
  keys 0/1/0.5/0.25 as floats; assert the value at each key hour equals the key, the value at window edges equals the
  neighbour key, and the finite-difference slope within 0.01 h of each edge and peak is < 1e-2 (linear gives ~0.5).
  Runs in the engine unit build; no harness.
- Parity: midpoints unchanged (ease(0.5)=0.5); at a quarter of a segment the value moves 15.6% instead of 25%.
  s990 time-lapse stills (pass 49's ten hours at Seyda Neen and Balmora, same bake, `?todease=0` vs default):
  identical at 7:15 / 18:30 / 13:00 / 1:00 (keys), differ only in between. Mean-abs pixel difference at keys
  must be 0 (within dither noise, so compare with `?dither=0` on both).
- Measurement target: none on the GPU; CPU < 0.001 ms (a few multiplies per call, ~12 calls a frame).
- Risks: (1) MP clock corrections: easing lowers the slope near keys, so a few-minute correction steps less
  there and slightly more mid-segment (max slope 1.5x linear); still sub-percent for a 5-minute correction at
  timescale 30. (2) Lua weather overrides (`weatherbindings.cpp`) set keys only, unaffected. (3) The glare fade
  (`:899-907`) stays linear, which is fine (it is a separate triangle).

### TD2: linear-light blend (P3, LOOK CALL, off by default)

- Same file. Add `osg::Vec4f lerpLinear(const osg::Vec4f& a, const osg::Vec4f& b, float f)` beside `lerp`
  (`:42`): per rgb channel `toSRGB(mix(toLinear(a), toLinear(b), f))` with the exact sRGB piecewise (or `pow 2.2`,
  cheaper and indistinguishable here), alpha linear.
- `getValue` is a template used for `float` too (fog depth): specialise only the `osg::Vec4f` instantiation
  (`:135-136`) to call `lerpLinear` when `sLinearTimeOfDay`; floats stay linear.
- In `calculateTransitionResult` (`:1368-1373`) use `lerpLinear` for FogColor, SunColor, SkyColor, AmbientColor,
  SunDiscColor under the same flag.
- Switch: `[Weather] web linear colour blend = false`; page knob `?todlinear=1`. Stays off until the maintainer
  judges the s990 pairs (pass 49's table: Clear dusk fog 132,100,84 -> 188,138,115). Offer it beside OT3-1110's
  `?floatscene=1` A/B, since both change the same frames.
- Test: same test file: midpoint of (157→0) in linear blend gives 115 ± 1 (sRGB), not 78; keys exact.
- **What vanilla did (pass 217, offline research).** Not provable from what we have: the repo holds no
  disassembly of Morrowind.exe, the vendored OpenMW tree has no upstream history (`2600f5ba5` is a code-only
  import) and `weather.cpp` says nothing about the colour blend (its only vanilla notes are about rain and
  thunder, `:207`, `:242`), and there is no vanilla reference screenshot anywhere in the repo. The ini keys
  (`Sky Sunrise Color` and so on, `Sunrise Time`/`Sunrise Duration`) define key colours and windows only, not
  the mixing space. The strong inference is that vanilla mixed in gamma (sRGB) space like OpenMW does today:
  Morrowind (2002) renders through DirectX 8 fixed function, which has no sRGB texture reads or sRGB
  framebuffer writes (those arrived with DX9), so the key bytes were fed to `D3DLIGHT8`/fog colour as they
  are and any CPU blend between them was a plain byte or float lerp. A linearise-mix-delinearise step would
  have been a deliberate extra for no visible reason on that pipeline. So the earlier line "vanilla mixes in
  sRGB" is *likely* but *unverified*; TD2 should be judged as a departure from vanilla's probable look.
- **Practical test if the maintainer wants certainty:** take a retail PC Morrowind screenshot at Seyda Neen,
  Clear weather, 19:30 and 6:30 (dusk/dawn mid-window), then s990 stills at the same place and hours with
  `?todlinear=0` and `=1` (the knob needs TD2's diff first). Compare the fog and sky hue at the horizon: the
  table above predicts 132,100,84 (gamma mix) vs 188,138,115 (linear) for the fog midpoint. s1280 does not
  vary the hour, so s990 is the right scenario.
- Risk: it makes every dusk window brighter mid-way, so night arrives later in the window; that is the look call.

### TD3: fade the sun disc (P3)

- `weather.cpp:857-861` calls `sunDisable()/sunEnable()` at `mNightStart`/`mSunriseTime`. Replace with an alpha
  ramp: keep enabled from `mSunriseTime - 0.25` to `mNightStart + 0.25`, and pass a fade
  `clamp(min(h - (mSunriseTime - 0.25), (mNightStart + 0.25) - h) / 0.25, 0, 1)` to the sky manager
  (`SkyManager::setSunglare`/sun disc material alpha in `mwrender/sky.cpp`, the same uniform the sun's
  `mSunDiscColor` alpha goes through; check the sunglare work approved 2026-11-30 does not already own it).
- Switch: shares `[Weather] web ease time of day`. Parity: identical outside 5:45-6:15 and 19:45-20:15.
- Risk: the disc below the horizon during the extra 15 min is hidden by the depth test against terrain/sea only
  where they are drawn; over open sea at the horizon line the fade itself covers it.

**Pass 115 correction (TD3).** The disc already fades in OpenMW's `calculateWeatherResult`: sunrise alpha
`hour - mNightEnd` (0 to 1 over `mSunriseDuration / 2`), sunset alpha `1 - fade^2` reaching 0 at `mNightStart`. Alpha
is 0 at the `sunDisable()`/`sunEnable()` hours, so there is no pop and no 15-minute ramp is needed. The patch only
changes the shape under the TD1 switch: smoothstep for both ramps (no full-slope start at 6:00, no slope-2 end at 20:00).

### Order and rebake

TD1 + TD3 in one engine commit (one rebake, no peer change, no assets); TD2 in the same commit behind its off
switch so the look call needs no new bake. The proof run (s990 stills, `?todease=0` vs default and `?todlinear=1`)
is the coordinator's.

**Re-checked at 84a1a3eba (pass 96).** `weather.cpp` (:38-46, :65, :857-861, `calculateTransitionResult` :1354/:1368-1373), `sky.cpp`, `postprocessor.cpp:639-648`, `world.lua:228`: no commits since the spec, every line holds. Tonight's merges: OT3-1546's ?nightlift=1 overrides `Weather_Clear_Sky_Night_Color`/`Fog_Night_Color` by fallback lines pushed after the bundled ones; the eased curves here interpolate between those same keys, so a ?nightlift still is not a test of the curve and the OT3-1515 banding read must be done with nightlift off (or as its own row). ?expfog=1 changes where fog colour dominates at dusk; same rule. OT3-1538/1548/1549/1555: none.
