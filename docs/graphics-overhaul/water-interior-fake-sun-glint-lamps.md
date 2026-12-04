# Interior water: a glint from a sun that is not there, no glint from the lamps, and a full static redraw

Pass 50, 2026-12-04. Run-free, read-only: `openmw/files/shaders/compatibility/water.frag`,
`openmw/files/shaders/lib/core/lighting_fragment_impl.glsl`, `openmw/apps/openmw/mwrender/renderingmanager.cpp`
(`configureAmbient`), `openmw/apps/openmw/mwrender/water.cpp` (`Reflection`), the web settings block in
`play/index.html` (`[Water]`, the lighting knobs). Not covered before: `archive/water-reflection-shore.md` is about
exterior shore reflections ("the interior water unchanged"), `archive/lighting-light-limits.md` only names the
interior reflection camera under OT3-1049 (its light-list cache key). Interior water means cave pools, the Vivec
Underworks and canton sewers, flooded Dwemer ruins, Mournhold's sewers.

Priority: **P2** (IW1), **P3** (IW2, IW3). Engine shader/C++ only, a rebake, no assets, no licence question.

## What we have now (code read; to confirm with screenshots, see "Evidence to take")

1. **A sun glint indoors, from a fixed direction.** `configureAmbient` puts the interior "sun" at
   `(-1, 45 deg, 45 deg, 0)` as a direction ("total nonsense but it's what Morrowind uses",
   `renderingmanager.cpp:~595`), coloured with the cell's directional colour, specular = diffuse, visibility 1.
   Normalised that is `(-0.67, 0.53, 0.53)`: a sun 32 degrees up in the north-west. `water.frag:195-202` gives the
   water its sharp sun highlight (`SPEC_HARDNESS 256`, `SPEC_BRIGHTNESS 1.5`) against that vector with
   `sunSpec.a = 1`, so a still cave pool shows a bright, cell-tinted sun spot whenever the player looks north-west
   across it, and none any other way. With `sunlight scattering = true` (default) the same vector also tints the
   refraction (`water.frag:236-243`, `sunHeight 0.53 > 0`). On objects this light is the vanilla interior
   directional light and is fine; only the water's mirror-like highlight makes it read as a sun.
2. **The lamps never glint on the water.** The water's point-light term is `doSpecularLighting`, which exists only
   for clustered lighting (`lighting_fragment_impl.glsl:56-75`); every other method returns `vec3(0)`. The web
   cannot run clustered lighting (GLSL 430 SSBOs; `play/index.html` lighting knobs), so a torch-lit pool, the one
   place where a reflected lamp would read as Morrowind's "wet stone and firelight", has no highlight at all.
   WebGPU shares the GLSL through `wgsl-bake.mjs`, so both renderers behave the same.
3. **Interiors reflect every static, exteriors only the sky.** The web sets `reflection detail = 0`
   (`play/index.html` `[Water]`, the dark-band decision), but `Reflection::calcNodeMask` clamps interiors to at least
   2 (`water.cpp:466`), so in any interior with water the reflection camera culls and draws every static a second
   time (with the main view's light lists, OT3-1049). This is the right look (a cave pool mirroring its walls is
   most of its charm) but it is a full second scene pass, unmeasured: no s990/s1280 view stands in an interior
   with water.
4. Water colour indoors is `WATER_COLOR * length(cell ambient)`: dark caves get near-black water. That is vanilla
   in spirit and not proposed for change.

## Improvements

**IW1 (P2): drop the fake sun's highlight on interior water, light it with the nearest lamps instead.**
- Add a `bool isInterior` uniform on the water stateset (set in `Water::changeCell` where `mInterior` is set). When
  true, skip the sun specular and the sunlight scattering (`specular = 0`, `lightScatter = 0`).
- Give `doSpecularLighting` a non-clustered body: loop over the drawable's per-object light list (the same
  `PointLight` UBO and indices the object shaders read under `lighting method = shaders`), with the existing
  `specularIntensity` at shininess ~200 and `calcAttenuation`. The water plane is one huge drawable, so its light
  list (chosen against the drawable's bound) is a poor pick for a big pool: feed it instead the 4 lights closest
  to the camera that are within their radius of the water level (CPU, once a frame, from the light manager's
  sorted list), as a small uniform array.
- Look: firelight smeared in the ripples of the Underworks canals and cave pools, colour of the lamp, nothing where
  there is no lamp. That is how Morrowind interiors already read on the walls; it adds no new kind of light.
- Cost: GPU only, the water fragments only, 4 lights x ~12 ALU: under 0.1 ms at 1080p on the Arc, zero on frames
  without interior water. CPU: a 4-light pick, negligible. Within every tier's budget (`~/opentes3-work/perf-budget.md`),
  "low" included only if measured at 0 on s990 (otherwise keep IW1's sun removal on low, it saves cost, and the
  lamp glint mid/high only).
- Risk: browser none beyond a rebake (uniform array of 4, WebGL2-safe; WebGPU via the bake). MP none (render only).
  Watch FXC-cleanliness (OT3-1500) for the loop.

**IW2 (P3): measure the interior reflection pass, then decide its tier default.**
- Add one interior-with-water view to s990 (Vivec, Arena Canton Underworks, or a Bitter Coast cave with a pool) and
  record frame p50/p95 with `?refldetail` forced to the clamp (2) against reflections off (needs a small change:
  let the web drop the interior clamp on "low" only, through a setting such as `[Water] interior reflection
  detail`).
- Expectation from the exterior numbers (a second cull + draw of the statics): 1-3 ms CPU in a big interior. If
  "low" is over budget there, low gets sky-free plain water indoors (the refraction stays), mid/high keep the walls.
- Do OT3-1049 (view-keyed light-list cache) before the measurement, or the reflected walls are lit as seen from
  the main camera.

**IW3 (P3): the wall reflections take the lamp glow, not the fake sun.** Follows from IW1: in the reflection
pass, objects already use the cell's directional light as the main view does, so nothing changes there; only the
water's own highlight was wrong. Listed so that a later "fix the interior sun" change does not touch object
lighting (vanilla look) by mistake.

## Evidence to take (next harness run that already goes indoors; no run started for this note)

- A screenshot pair in a pool interior, facing north-west and south-east across the water: the glint should show
  only facing north-west (confirms item 1).
- A torch held over the same pool: no highlight on the water (item 2).
- `s990`-style frame p50/p95 in that interior with the reflection on and off (item 3).

## Tickets

New Backlog ticket OT3-1517 for IW1 + IW2 (child of OT3-1065, module "22 Built-in performance"); related OT3-1049 (light-list
cache key), OT3-1156 (exterior reflections), OT3-1500 (FXC-clean shaders).
