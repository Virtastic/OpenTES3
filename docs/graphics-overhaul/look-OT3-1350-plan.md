# OT3-1350 Dwemer stack steam: implementation plan (pass 153, notes only)

Source item: `archive/smoke-steam-plumes-lit-wind-distance.md` SM7 (P3, LOOK CALL). Look call text: `look-calls.md`
("OT3-1350 steam on the Dwemer stacks"). This is the plan; no diff yet. Nothing here is built until the maintainer
says yes on the look call.

## Summary

Do not write a new particle system. Reuse the retail `meshes\x\ex_volcano_steam.nif` emitter (the 215 Red Mountain
steam placements already render it on both renderers) by **attaching a scaled copy of it to the top of
`ex_dwrv_steamstack00.nif` at load**, through a new meshfix entry kind `attach:`. Wind comes from a small
`WindAffector` that SM3 (OT3-1337) needs anyway; whichever ticket lands first adds it, the other reuses it. Off by
default behind `[Models] dwemer steam` and the page flag `?dwsteam=1`. Estimate: about 1 day (attach + setting + test),
plus about half a day for the WindAffector if OT3-1337 has not landed. Down from the 1-2 days in the look call,
because the emitter, texture, colour ramp and the WebGPU path all exist already.

## Which meshes and refs carry stacks

From pass 36's scratch readers over the retail ESMs (session log line ~492; SM7 text):

| mesh | record | placements | in scope |
|---|---|---|---|
| `x\ex_dwrv_steamstack00.nif` | STAT `ex_dwrv_steamstack00` | 47 (41 exterior, 6 interior) | **yes, exterior only** |
| `furn_dwrv_steam_00` (interior pipe; mesh path to confirm) | STAT | 16 | no (interior props; a separate call) |

- The stack NIF has **no** particle node; only one of the 41 exterior stacks has a vanilla steam placement within
  400 units, so no doubling problem except that one (handled by a distance check in the test's data step, below).
- No placement is tilted over 10 degrees (0 of 349 checked in pass 36), so local +z is up for every stack.
- Interiors are excluded on purpose: a ruin's inner pipes are lit by lamps, and steam there is a separate look
  question. The attach applies to the mesh wherever it is placed, so the exterior-only rule is enforced at runtime by
  `cell->isExterior()` (see step 3); 6 interior placements stay still.
- Re-derive the counts at implementation time with `server/tools/esm-reader.mjs` (CELL refs by `NAME`
  `ex_dwrv_steamstack00`, split by the cell's interior flag); print counts only, never a ref dump.
  **Re-derived (pass 157, 2026-12-04):** `readRecords` over Morrowind/Tribunal/Bloodmoon.esm, CELL `NAME` subrecords
  equal to `ex_dwrv_steamstack00` (case-insensitive), split by `DATA` flag bit 0: **41 exterior, 6 interior** (matches).
  Counts CELL records per file, so a cell re-listed by an expansion would count twice; none changed the total.

## What exists today (checked in this tree)

- `openmw/files/data/meshfixes/meshfixes.yaml` + `components/nif/meshfixes.cpp`: per-mesh fixes (vertex, drop,
  alpha, texture), hash-checked, applied in memory at load, gated by `[Models] mesh cleanup`. No entry kind adds
  nodes yet.
- `components/nifosg/nifloader.cpp:805` `handleParticleSystem`, `:1200` `handleParticlePrograms`: the NIF particle
  path (`NiParticleSystemController`, gravity, grow-fade, colour data) that `ex_volcano_steam.nif` uses. Every
  vanilla steam system is local space (`NiBSParticleNode` flags 0xAA).
- `components/nifosg/particle.{hpp,cpp}`: `GravityAffector`, `GrowFadeAffector`, `ParticleColorAffector`;
  **no wind affector** (grep for `WindAffector` is empty in this tree and in `~/opentes3-work/gfx-diffs-combined`).
- Wind: `MWWorld::WeatherManager::getWindSpeed()` (weather.hpp:326) and `getStormDirection()` (:332);
  `renderingmanager.cpp:794/830` already pushes wind speed into the shared uniform state for vegetation sway.
- `objectpaging.cpp:338` drops `osgParticle::ParticleSystem` drawables from paged (far) objects. So a paged stack
  gets no steam: steam only within the active grid. That is correct for cost and matches every other vanilla plume;
  far plumes are SM5 (OT3-1346) territory.
- WebGPU: particles are ordinary drawables with `particle` permutation (`permutations.mjs:42`); the volcano steam
  already draws in the WebGPU frames. No WGSL change.

## Files and functions

1. **`components/nif/meshfixes.{hpp,cpp}`**: new fix kind
   ```yaml
   - mesh: meshes/x/ex_dwrv_steamstack00.nif
     hash: <retail hash, from mesh-cost.mjs>
     fixes:
       - attach:
           model: meshes/x/ex_volcano_steam.nif
           at: [0.0, 0.0, <cap z>]     # top of the stack's bound, read from the NIF at implementation
           scale: 0.6
           rate: 20                     # overrides the controller's birth rate (volcano: higher)
           exterior_only: true
           setting: dwemer steam        # [Models] key that must be true
   ```
   Parsed into a `MeshAttach` struct; unknown keys are an error (as the other kinds). The cap height: read the
   stack's `NiTriShape` bound max z in `mesh-cost.mjs` (pass 36 estimated ~1,079 + 856 offset; do not trust that,
   measure). Write the entry inside a new hand block, not the generated blocks.
   **Measured (pass 157, 2026-12-04):** `parseNif` + `fixableShapes` (`server/tools/mesh-cost.mjs`) on
   `meshes\x\ex_dwrv_steamstack00.nif` from `play/mwdata/*.bsa`: 41 blocks, 8 of 11 shapes pass `fixableShapes`
   (the other 3 are skipped: animated, shared data or non-TriShape), world-space z spans **-255.3 to 1935.1**, local
   max z 1079.4. So the cap is at about **z = 1935** in the mesh's root space (pass 36's 1,079 + 856 offset holds).
   Caveat: the 3 skipped shapes are not in that max; if one is the cap, re-check with all shapes.
   **Checked (pass 161):** walking every shape with no filter, the 3 skipped are the unnamed `NiTriShape`s under
   `RootCollisionNode` (collision only, never drawn), max z 712.3, 1934.4 and 1234.8. The drawn top stays **1935.1**
   (`Tri ex_dwrv_steamstack00 7`); the diff's `at: [0, 0, 1935]` is unchanged.

2. **Attach at instance time, not in the NIF cache**: `apps/openmw/mwrender/objects.cpp` `insertModel` (where the
   model is instanced for a ref) looks up `MeshFixes::attachesFor(model)`; when non-empty, the setting is on, and the
   ref's cell is exterior, it instances the attached model via `SceneManager::getInstance`, wraps it in a
   `PositionAttitudeTransform` (at, scale), and adds it under the ref's base node. Overriding the birth rate: walk the
   attached instance for `NifOsg::Emitter`/`ParticleSystemController` and scale its birth rate, through a
   small `SceneUtil::Visitor`, no loader change. Done this way, `ex_volcano_steam` stays one cached template; each stack
   holds a cheap instance (particle systems are deep-copied per instance already, as for every vanilla emitter).
   Removal: the attachment lives under the ref's node, so cell unload and `removeObject` clean it up for free.

3. **Setting**: `components/settings/categories/models.hpp` `mDwemerSteam` (bool, default `false`), key
   `[Models] dwemer steam`, documented in `files/settings-default.cfg`. Read once per insert; a live toggle applies to
   stacks inserted after (next cell load). No live re-walk: not worth the code for a look option.

4. **Wind (shared with OT3-1337 SM3)**: `NifOsg::WindAffector` in `particle.{hpp,cpp}`, copying
   `GravityAffector::beginOperate`'s world-to-local transform caching; `operate` adds `wind * dt` to the velocity
   (`wind` in world units/s, transformed into the system's local space). A `SceneUtil::WindState` singleton
   (direction xy, speed) set each frame in `RenderingManager::update` next to line 830 from `getWindSpeed()` and
   `getStormDirection()` (direction falls back to +y when not a storm, matching vegetation sway). Strength: `30 x
   windSpeed` units/s, the SM3 number. The attach step adds a `WindAffector` to the attached system's
   `ModularProgram`; SM3 adds it to the classed vanilla plumes. If OT3-1337 lands first, this step is a one-line reuse.

5. **Page flag, `play/index.html`** in the `[Models]` defaults block: nothing written by default, so off on every
   tier. `?dwsteam=1|0` writes `dwemer steam = true|false` for one boot (QA, A/B). After a yes: mid and high write
   `true` as a defaults layer (a saved Options choice wins); low stays off. No Options checkbox: it is content, not a
   comfort setting (same as the other meshfix-driven looks). No HUD.

6. **Multiplayer**: client-only rendering of a static's decoration; no protocol, no peer effect (the sim peer is
   headless and loads no particle programs that matter). In multiplayer `[Models] mesh cleanup` is server-decided;
   `dwemer steam` is a per-client look setting and needs no server agreement since it changes no collision or state.

## Frame cost

Per stack: one particle system at volcano scale 0.6 and rate 20/s; volcano life is ~2-4 s, so ~40-80 live
particles, one 64x64 alpha-blended sprite, depth write off.

- **CPU**: particle update ~80 particles x (gravity + grow-fade + colour + wind) per stack. A ruin has 3-8 stacks in
  the active grid at most; worst case ~640 particles, ~10-20 µs per frame in wasm (estimate from SM3's "a few µs
  for 2,800 madds"). Culled systems still step unless OT3-1149 (SM6, freeze culled systems) lands; with it,
  stacks behind the camera cost nothing.
- **Draw calls**: +1 per visible stack (each system is one drawable): +3-8 near a ruin.
- **GPU fill**: the cost driver, and it is close range only.

| GPU | near a ruin, 1080p | notes |
|---|---|---|
| Arc A750 (lab) | ~0.03-0.08 ms | noise in the s994 budget |
| Intel UHD 620 / Iris Xe | ~0.2-0.5 ms / ~0.1-0.25 ms | overdraw when the camera stands inside a column; why low stays off |

Away from Dwemer ruins: 0. Memory: one shared template + per-instance particle arrays (~80 x 100 B), under 10 KB per
ruin. Download: 0 (retail mesh and texture; the yaml grows by a few lines). Estimates to be measured, not assumed:
`DRAWUP_QUERY` frame time at the Arkngthand pose with `?dwsteam=1` vs `0` on both renderers.

## WebGPU coverage

Same drawable type, same `particle` permutation, same sprite and blend as the volcano steam the WebGPU frames already
show. The wind is CPU-side (affector), so no shader change at all on either renderer. Check after the bake: the
Arkngthand frame pair (below) on WebGPU matches WebGL2 within the usual parity threshold.

## Risks

- **Doubling** at the one stack with a vanilla steam placement within 400 units: accept (two columns side by side
  look plausible) or skip it by ref; the look-call frames decide. Not a blocker.
- **Mods**: the meshfix is hash-checked; a replaced `ex_dwrv_steamstack00.nif` (e.g. a mod with its own steam) gets
  no attach, so no doubling with mod steam.
- **Sorting**: alpha-blended sprites over the alpha-blended volcano style; identical to today's plumes, no new risk.
- **Lighting**: plumes inherit SM1/SM2's lighting issues (the fixed `(0.3,0.3,0.3)` normal; dark at night). If
  OT3-1296 lands first, the attached system can be tagged `particleClass = smoke` by the same visitor and gets the fix.
- **Paged distance**: no steam beyond the active grid (objectpaging drops particles). Consistent with the rest.
- **Rebake**: yes (C++, yaml and page are baked into the engine / openmw.data). No new assets, no licence issue
  (retail mesh reused at runtime, never copied; the plan's yaml is our own data).

## Static test (`server/test/dwemersteam.test.ts`, modelled on `edgeaa.test.ts` / `underwaterwobble.test.ts`)

Skips when `openmw/`, `play/` are absent (peer image rule). Checks, each failing on today's tree:
1. `meshfixes.yaml` has an entry for `meshes/x/ex_dwrv_steamstack00.nif` with one `attach:` whose model is
   `meshes/x/ex_volcano_steam.nif`, `scale` in (0, 1], `exterior_only: true`, `setting: dwemer steam`.
2. `meshfixes.cpp` parses the `attach` kind (regex on the key and the struct name) and rejects unknown keys.
3. `objects.cpp` insert path calls the attaches lookup and checks both the setting and `isExterior`.
4. `particle.hpp` declares `WindAffector`; `renderingmanager.cpp` sets the wind state in `update` from
   `getWindSpeed` and `getStormDirection`.
5. `settings-default.cfg` has `dwemer steam = false`.
6. Page: run the `[Models]` block with `withPageFns` for `?dwsteam=1` (writes true), `?dwsteam=0` (false), no flag
   (writes nothing) on low/mid/high, before the look call.
Plus a gtest in `components-tests`: the yaml parser accepts the attach entry and rejects a missing `model`; the
`WindAffector` moves one particle by `wind x dt` in world +y for a system rotated 90 degrees (the SM3 test).

## Proof after a bake (scenario, not part of this ticket's code)

New s1280 pose at Arkngthand's exterior facing the stacks, Clear weather filed by `_fixedpose.mjs`'s
`forceWeather`: with `?dwsteam=1` two frames 500 ms apart differ inside each stack's top box (moving plume) while
`?dwsteam=0` frames are identical there; with Ashstorm the column tops are displaced downwind by 0.5-1x their
height, with Clear under 0.15x; an interior Dwemer ruin frame with `?dwsteam=1` equals the one without (exterior only).
Frame time logged on WebGL2 and WebGPU.

## Order

After the yes: OT3-1337's WindAffector if not in yet (its own commit), then steps 1-5 and the test in one commit
(`CL (OT3-1350): ...`), one bake, the Arkngthand frames on the contact sheet for the maintainer. Without a yes:
nothing ships; this file stays as the plan.

## Diff written (pass 158, 2026-12-04)

`~/opentes3-work/gfx-diffs-combined/look-OT3-1350.diff` (sha256 `00fdb98ff94d`, 11 files, +368/-1; README section
there). Retail stack hash `764cce0f0b081a08de49b1bbd3b0ad40`. Differences from this plan: the page flag lives in
`play/streamfs.js` `engineOpts` (with the other `[Models]` switches), and the world wind is a static on
`NifOsg::WindAffector` rather than a `SceneUtil::WindState` singleton. Static test 6/6 (fails 6/6 before); host
syntax check rc 0 on the four C++ files. **Pass 161** adds the components-tests gtest to the diff (now 14 files,
+548/-1, sha256 `2be0a79b525b`; old kept as `look-OT3-1350.pre161.diff`): `nif/testmeshfixes.cpp` parsesAttachFixes (full
entry, path normalised, `meshAttaches` by hash, a replaced mesh's hash gets none), attachDefaultsAndRejects (defaults; rejects
no model, empty model, no setting, another setting, unknown key, scale 0 and 2, rate -1, a 2-number `at`, attach with
`shape`, a non-map attach), applyLeavesAttachesOut; all 3 pass natively through `wasm-build/nif-hosttest/run.sh` (66
tests: 65 pass, 1 skip). `nifosg/testwindaffector.cpp` (+CMakeLists): no wind leaves a particle alone; in a system turned
90 degrees about z, world wind +x 10/s over 0.5 s is local (0, -5, 0) and maps back to world (5, 0, 0); an ABSOLUTE_RF
system takes it as is; wind adds to the particle's own velocity. syn.sh rc 0 (not run: needs osgParticle linked; the
engine's components-tests build runs it). Stack: all 13 diffs `git apply` rc 0 on a fresh archive of `ac75fc182`.
