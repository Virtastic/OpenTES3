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
