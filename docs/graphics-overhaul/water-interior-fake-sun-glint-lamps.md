# Interior water: a glint from a sun that is not there, no glint from the lamps, and a full static redraw

> **Rebuild (pass 328): cheaper, step 2.** The redraw of the whole room for its mirror comes from a list of its own. The glint has landed.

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
  without interior water. CPU: a 4-light pick, negligible. Within every tier's budget (`perf-budget.md`),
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

## Implementation spec (pass 55, INDEX rank 6)

Rank 6 is "the original's clamps and distances back" (OT3-1194, OT3-1269, OT3-1171, OT3-1188, OT3-1326, OT3-1312)
plus this note's interior water (OT3-1517). Those six tickets already carry full write-ups from their archived notes;
the table gives each one's exact place, switch and parity so the bundle can be one engine commit and one bake.

### The clamp/distance bundle

| ticket | change (file:line) | switch (page knob) | parity check |
|---|---|---|---|
| OT3-1194 F1+F2 interior fog | `files/settings-default.cfg:147` `distant interior fog end` 16384 -> 7168 (or write it from the `play/index.html` fog block ~3360 so desktop stays upstream); F2: in `FogManager::configure(viewDistance, cell)` (`mwrender/fogmanager.cpp:34-50`) scale the interior fog colour by the same factor `configureAmbient` (`renderingmanager.cpp:561-580`) applies for `minimum interior brightness = 0.25` (`play/index.html:3634`) | `?intfog=16384` restores | s990 interior stills (Arrille's, a cave): far wall fog % matches the archive note's table within 5% |
| OT3-1326 U1 underwater range | `fogmanager.cpp:45-46` and `:70-71`: on the web use the classic `min(vd, 7168) * (1 - f)` .. `min(vd, 7168)` with `underwaterFog` (already passed into `configure`, `:53`) instead of `distant underwater fog start/end` (`settings-default.cfg:141-143`) | `[Fog] web classic underwater fog = true`, `?uwfog=0` | dive stills at day/night: fog % at 10/20/35 m matches U1's table (64/68/74% day) |
| OT3-1269 MD3+LE1+LE3 lamp day cap | soft knee on the point-light sum by the sun's headroom in `objects.vert:163-190` / `objects.frag` and `terrain.frag` (per pixel path, `lib/light/lighting.glsl`): `pt *= kneeCap(1 - luma(sun*NdotL + amb))`; uniform from `setSunColour` | `[Shaders] web light day cap = true`, `?daycap=0` | noon vs midnight Balmora streetlight footprint (archive note's 23.0 -> ~0.4 cells² at noon); night identical |
| OT3-1171 SG1+SG2+MD4 model-less lights | `components/sceneutil/lightutil.cpp:60-91` (`configureLight`): for model-less lights (no mesh) set constant attenuation `1 + radius / 1.75` (the ticket's formula; `:69-70` set `constantAttenuation` today) so a light is never brighter than its texture, and reach back to the record radius (the ticket's SG2) | `[Shaders] web modelless light clamp = true`, `?mlclamp=0` | coast-ref floor brightness p50 <= 1.0 (from 1.95); ghostgate glow footprint near the original's |
| OT3-1188 FL1 particle clamp | `shadervisitor.cpp:780` already forces per-vertex for particles: add a `@clampParticles` define so `clampLighting` (`lib/light/clamp.glsl:5-7`) does `min(x, 1)` for particle drawables only | `?pclamp=0` | candle/torch close-ups: flame pixels equal texture colour (not white); spell school colours kept |
| OT3-1312 GL1 self-lit creature effects | `animation.cpp` (`:462` pattern, the white ambient override used for spell effects): apply the same `material->setAmbient(1,1,1,1)`+emission to the 65 listed self-lit systems (by NIF list in the note, or "additive and source ignore") | `?selflit=0` | atronach/ghost stills in their tombs: particle luma >= 0.8 of texture (from 0.04-0.22) |

- All are shader/C++ + settings: one engine rebake, no peer, no assets, zero or negative frame cost (on for every
  tier by `perf-budget.md`; verify with one s989 pair, budget for low is +0).
- `clamp lighting = false` (`play/index.html:3646`) stays: these are targeted clamps, not the global one.
- Risks: LOOK of each is vanilla's, but OT3-1269 and OT3-1171 were tagged as the original's look already approved
  ("free, no new look"); OT3-1194's shorter fog must be checked against OT3-1049 lights in big interiors (Vivec
  cantons). WebGPU: shaders go through `wgsl-bake.mjs`; keep FXC-clean (OT3-1500's checker).

### Ready patch for the clamp bundle (pass 116)

`~/opentes3-work/gfx-diffs-combined/rank6-parity.diff` (README section there) implements the six rows above at
`2d69abd8b`: 19 files +457, one engine rebake, apply --check clean alone and on ranks 1-3+5. Formulas in a new pure
header `components/sceneutil/webclamps.hpp`, tested on the host by `server/test/webclamps.test.ts` (fails before,
7/7 after). Engine switches default true: `[Fog] web classic underwater fog`, `[Fog] web interior fog boost`,
`[Shaders] web light day cap`, `web modelless light clamp`, `web particle clamp`, `web self-lit particles`; page
knobs `?intfog=N ?uwfog=0 ?fogboost=0 ?daycap=0 ?mlclamp=0 ?pclamp=0 ?selflit=0`. Deviations from the table:
OT3-1171 uses the archive note's constant attenuation 1 (not `1 + radius/1.75`) plus the record reach; OT3-1269's
per-vertex path caps against the unshadowed sun (the per-pixel path uses the shadowed one); OT3-1312 keeps colour
keys (the fade) and adds emission g instead of switching to colour mode EMISSION, list in the header rather than
meshfixes.yaml. GLSL and the WGSL corpus are unverified until the bake (new uniform + define). IW1 is not in it.

Pass 117: the OT3-1312 list's four summon/glow paths checked against the retail BSAs (read-only python scan of
`play/mwdata`): `meshes\\amalexia_summon.nif` (Tribunal.bsa, NiAutoNormalParticles), `meshes\\spriggan_summon.nif` and
`meshes\\xspriggan_summon.nif` (Bloodmoon.bsa, both NiAutoNormalParticles), `meshes\\smoke_green.nif` (Morrowind.bsa,
NiRotatingParticles). All four at the mesh root as listed: the list in `rank6-parity.diff` is right, no change.

### Ready patch for IW1 (pass 117)

`~/opentes3-work/gfx-diffs-combined/rank6b-iw1.diff` (README section there), made on a `git archive` copy of
`904229797` with ranks 1-3+5+6 applied: 8 files +302 (water.cpp, water.hpp, new pure header
`components/sceneutil/waterlamps.hpp`, settings `water.hpp`, `settings-default.cfg`, `water.frag`, `play/index.html`,
new `server/test/waterlamps.test.ts`). It applies alone on HEAD as well as on the stack (it touches none of their
lines).
- C++: `ShaderWaterStateSetUpdater` adds `waterInterior` (float, not bool: the WebGPU bridge's scalar slots),
  `waterLightCount`, `waterLights[4]` (view pos, radius) and `waterLightColors[4]`; each cull it walks the node path
  once for the `LightManager`, takes `getLightsInViewSpace(cv, initialViewMatrix, frame)` (the same per-view list the
  room is lit with, OT3-1049), rebuilds each lamp's world z through the inverse view and calls
  `WaterLamps::pick`: off or exterior gives 0; else lamps whose sphere reaches the water plane (`|z - level| <
  radius`) and are not faded to black, ordered by the light manager's own key (d^2 - r^2), first 4.
- Shader: `if (waterInterior > 0.5) sunSpec.a = 0.0;` after the visibility fade (kills the glint, its share of
  `waterTransparency` and the scattering); `pointSpecular` becomes `waterLampSpecular(...)` indoors (Blinn-Phong,
  hardness 200, `1 - smoothstep(0.75r, r, d)` edge fade, constant bound 4 with a break on the count, no sampling in
  the loop) and stays `doSpecularLighting` otherwise. Off and exteriors: the same expressions as before.
- Switch: `[Water] web interior lamp glint = true`, page `?iwglint=0` (one boot, nothing written by default).
- Checks: `git apply --check` clean alone on HEAD and stacked on ranks 1-3+5+6; host `g++ -fsyntax-only`
  (`syn.sh`, `-D__EMSCRIPTEN__`) on `water.cpp` rc=0 alone and stacked; `waterlamps.test.ts` 3 fail + 1 skip before,
  4/0 after (alone and stacked); with webclamps and the three water tests 19/0.
- Not checked: the GLSL compile (no preprocessed-shader glslang run) and the WGSL bake of the two `vec4[4]` uniform
  arrays (if `wgsl-bake.mjs` refuses a uniform array, split them into eight vec4s); the look (pool NW/SE pair,
  torch over water) and the GPU cost (< 0.1 ms target) need IW2's interior s990 view on a bake.

### IW1: interior water without the fake sun, with lamp glints (OT3-1517)

- `openmw/apps/openmw/mwrender/water.cpp`:
  - `ShaderWaterStateSetUpdater` (`:689-720`): add `osg::Uniform("isInterior", false)` and a
    `osg::Uniform(osg::Uniform::FLOAT_VEC4, "waterLights", 4)` + `"waterLightColors"` (vec4 x4: pos.xyz/radius,
    rgb/attenuation), and `int waterLightCount`.
  - `Water::changeCell` (`:855-872`): set `isInterior` from `mInterior`.
  - Per frame (the updater's `apply`): when interior, take the light manager's sorted light list
    (`SceneUtil::LightManager::getLightsInViewSpace`, `lightmanager.cpp`), keep the 4 nearest the camera with
    `|z - waterLevel| < radius`, write their view-space positions and colours. Exterior: count 0.
- `openmw/files/shaders/compatibility/water.frag`:
  - `:191-202`: `if (isInterior) sunSpec.a = 0.0;` before the specular term (kills the sun spot and, via
    `sunSpec.a`, the scattering at `:242`).
  - `:255`: replace `doSpecularLighting(...)` (clustered-only, `lighting_fragment_impl.glsl:57-76`) with a local
    `waterLampSpecular(viewPos, viewNormal)` looping `waterLightCount` (const bound 4, unrolled, WebGL2 and FXC
    safe): `specularIntensity(n, v, 200.0, l) * colour * calcAttenuation-like falloff`.
- Switch: `[Water] web interior lamp glint = true` (`components/settings/categories/water.hpp` +
  `settings-default.cfg`), page knob `?iwglint=0` in the `[Water]` block (`play/index.html:3448-3455`); off restores
  the current shader path exactly (uniform false, count 0).
- Parity: exteriors bit-identical (count 0, `isInterior` false): s990 exterior stills must match the base bake.
  Interior: the NW/SE screenshot pair over a pool (no glint either way), a torch held over the water (a lamp-coloured
  highlight).
- Measurement: GPU < 0.1 ms on the Arc at 1080p in the pool view; CPU pick < 0.01 ms. Needs IW2's interior view in
  s990 (below) to read it.
- Risks: 4 lights per frame flicker in and out when the nearest set changes: fade each by
  `1 - smoothstep(0.75r, r, d)` (the same fade the light manager uses). WebGPU: `waterLights` arrays go through the
  bridge's uniform slot path (check `wgsl-bake.mjs` handles a uniform array; if not, four vec4 uniforms).

### IW2: measure the interior reflection pass

- s990 gains one view (Vivec Arena Canton Underworks or a Bitter Coast pool cave); scenario-only change in
  `wasm-build/mp-scenarios/s990-*.mjs` view list. `water.cpp:466` clamps interior reflection detail to >= 2; add
  `[Water] web interior reflection detail` (default 2) read there, page knob `?irefl=0` for the A/B.
- Target: if the pass costs > 0 ms p50 on low, low ships `web interior reflection detail = 0`; mid/high keep 2.
  Do OT3-1049 first. The run is the coordinator's.

**Re-checked at 84a1a3eba (pass 96).** C++ and shader refs (`renderingmanager.cpp:561-580`, `fogmanager.cpp:34-50`, `lightutil.cpp:60-91`, `water.cpp:466`, `water.frag`, `lighting_fragment_impl.glsl`, `clamp.glsl:5-7`, `objects.vert:163-190`, `shadervisitor.cpp:780`) hold; `animation.cpp` gained 21 lines (OT3-1538) far from the light attach code. Page refs moved: minimum interior brightness 3502 -> 3634, `clamp lighting` 3514 -> 3646, `[Water]` block 3320-3327 -> 3448-3455 (updated above). Tonight's merges: OT3-1546's ?lightquad=A|B rewrites `LightAttenuation_*` fallbacks, the same distances this bundle restores; the bundle's stills must run with lightquad off, and if the maintainer picks a lightquad look the clamp/distance values here need a second look. ?expfog=1 interacts with the interior fog item (F1): one switch per still. OT3-1538's new OVERRIDE material uniforms do not touch the lighting clamps. OT3-1548/1549/1555: none.
