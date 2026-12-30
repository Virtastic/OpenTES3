# Upstream OpenMW rendering changes since our fork (2026-07 to 2026-12): what to port

Pass 60 (2026-12-04). Source: GitLab API, merged MRs into `master` since 2026-06-25 (359 MRs; filtered by title,
then read), and upstream `CHANGELOG.md` (now headed 0.53.0) diffed against ours. Our `openmw/` came in on
2026-07-02 (`2600f5ba5`) from upstream master at 0.52-dev; no OT3 commit names any MR below.

**Correction to `archive/upstream-openmw-community.md`:** it lists #6359, #7176, #8853, #9252, #9301, #9357,
#9398, #9422 as "0.52, we already have". They are in upstream's **0.53.0** section and **not** in our tree
(our CHANGELOG stops at #9157; code checked for !5470, !5501, !5678, !5689). Clustered lighting (#6900) we do have.
Pass 61 corrected the archive note with a per-issue table: #9252, #9357, #9398, #9422 go in OT3-1530's bundle
(!5470, !5636, !5689, !5608); #6359 and #8853 ride OT3-1529 (!5501, !5678); #7176 skipped (pass normals off);
#9301 stays P3 (!5442).

Every link is `https://gitlab.com/OpenMW/openmw/-/merge_requests/<n>`. Effort: S < half a day, M 1-2 days, L more.
All are engine rebakes (C++ and/or shaders in `openmw.data`); none touches multiplayer state.

## Autumn 2026, second look (pass 323, 2026-12-22)

GitLab API, 290 merges from 2026-09-01 to 2026-12-21 read by title, 15 descriptions and 12 diffs read. New against the table below. "Hunks that do not
apply" is `git apply --check` on our tree. Speed figures are **upstream's own**, not measured by us.

| MR | merged | what players get | hunks that do not apply | P |
|---|---|---|---|---|
| **!5506** Lua frame time (OT3-2211) | 09-16 | one cached Lua object per game object instead of a new one at every read; no walk of every script for statistics each frame. Upstream aims it at "heavy script loads", and ours is one: 4.8 to 5.4 ms of a town frame is Lua (finding 710) | 4 small ones; **drafted: `up-5506-lua.diff`** | **P1**, for the main-thread lane |
| **!5790** Bullet (OT3-2212) | 12-13 | physics 20-40% less, more where many people push against each other: towns with friends, and the sim peer | 12 of its 15 files; **exact plan below (pass 324)** | **P1**, main-thread lane; by hand |
| !5772 people's clothes loaded ahead | 11-21 | `loadCells` 20-30% less where many NPCs stand. Our network prefetch names the clothes already (OT3-1922); this also **parses** them on the preload thread. `Npc::getModelsToPreload` (`npc.cpp:478`) still skips everyone without an inventory, which is every NPC not met yet | small | **P2** |
| !5809 cell references | 11-25 | a cell's references looked up in O(n log n), not O(n^2) | 2 | P2 |
| !5903 Intel Gen8 driver | 12-21 | everything black on Intel HD 5500 with Windows GL: the driver returns zeros when a uniform struct is read whole | 6 | P3: a browser goes through Direct3D there, so we should not see it. Remember it if a report says "black world, right sky" |
| !5899 camera switch | 12-21 | each switch between first and third person leaves one more callback on the player's root bone, about 16 kB and a little work every frame | 0 | P3 |
| !5874 repeated glow | 12-16 | a glow played again and again uses up texture units. Ours has the same flaw (`GlowUpdater::removeTexture` leaves the `TextureType`), but only doors and containers are lit that way here | 2 | P3 |
| !5891 NIF lighting modes | 12-20 | one unused file of the original game is affected | 2 | P3 |
| !5650 day/night switches | 10-14 | lit windows by day until the first evening | 0 | P3, mods only |
| !5500, !5551 sounds ahead | 09-05, 09-19 | first plays without a stall; up to 1 MB held whole | 17, 20 | our V1 and V2 cover voices and music another way; loose `.wav` effects stay open (7 reads, 3.9 s live) |

Not for us: !5887 (other worldspaces), !5855, !5840, !5774 (ESM4). !5532, !5554, !5636, !5608, !5689, !5470, !5401 are in the table below (OT3-1530).

**`up-5506-lua.diff`** (`~/opentes3-work/gfx-diffs-combined/`, base `d433dc5d4`): upstream's change with our two loops (the sim peer's skipped scripts, OT3-288) kept.
Checked: the cache keys a cell by its address, and ours frees cells only when the world is cleared, which also clears the cache; no script of ours
compares objects by identity. **Wrong on the last point, and the draft is out of date** (2026-12-22): two scripts keyed tables by handles (OT3-2543), and upstream's reuse rule had to be tightened. Take
`4d71deafe` on `ot3-fan-b6-uplua`, not the draft; see [`scripts-and-physics-cost.md`](scripts-and-physics-cost.md). Compile check only (syn-hooks, g++ and clang, with and without test hooks, and as Emscripten): 11 files, 66 of 66 ok on the base; it applies on
`2e333f582` but was not compiled there. Not baked, not run, and upstream's own test is left out. Proof: `lua` in the new `phases=` telemetry (OT3-1825) in a town, before and after.

## Upstream's Bullet change, !5790: the plan (OT3-2212, pass 324)

**Built on 2026-12-22** as planned, A to G, one commit each, on `ot3-fan-b6-lightsim`; the same result to the last bit, 8 to 37% less time per step on the host. Not run in a browser or on the sim peer. Numbers:
[`scripts-and-physics-cost.md`](scripts-and-physics-cost.md). The plan stays below as the record of what each step must keep.

Merged 2026-12-13 as `4fd7f014`, eight commits, 15 files. Read whole and tried on our tree with `git apply --check`: 3 files apply (`actorconvexcallback.cpp`, `physicssystem.hpp`,
the new test), 12 do not. Those 12 are mostly a matter of place: we put rooms, phases and friends into the same functions. **Take the ideas one by one, not the patch.** Not compiled, not measured by us. Paths under
`openmw/apps/openmw/mwphysics/`.

| step | file and place | what to do | what of ours must stay |
|---|---|---|---|
| **A. No list of touching pairs** | `physicssystem.cpp`, constructor, `mBroadphase = std::make_unique<btDbvtBroadphase>()` | make it a local, set `m_deferedcollide = true`, then move it in. Bullet then stops building a list of overlapping bodies at every move, which the game never reads | nothing in the way: nobody in `apps` or `components` calls `performDiscreteCollisionDetection` or reads the pair cache (searched) |
| **B. A body does not test itself** | `actorconvexcallback.hpp`, `needsCollision`; `.cpp`, first lines of `addSingleResult` | `proxy->m_clientObject != mMe &&` **first**, then the base, then `bodiesCollide(mMe, proxy)`; drop the test in `addSingleResult` | `bodiesCollide` (OT3-207, OT3-505: phases, players and friends pass) |
| **C. Shots skip the shooter early** | `projectileconvexcallback.hpp`, `needsCollision`; `.cpp` | the caster and the shot itself refused first; drop the two tests in `addSingleResult` | the phase test, **the null caster**, and finding 961's two early returns in `addSingleResult`: they ask `isValidTarget` and must stay before the base class |
| **D. Rays skip the ignored early** | `closestnotmerayresultcallback.cpp` | move the ignore list and the target list from `addSingleResult` to the end of `needsCollision`; `addSingleResult` goes, in the `.hpp` too | the room test (OT3-875) stays in front |
| **E. Getting unstuck ignores people sooner** | `movementsolver.cpp`, `ContactCollectionCallback` | add `CollisionType_Actor` to the types taken out of the mask; drop the `isActor` pair test | `needsCollision` with `bodiesCollide` |
| **F. Sight stops at the first wall** | `phasefilter.hpp`, **a second class** beside `RoomRayResultCallback`; `mtphysics.cpp:791`, `hasLineOfSight` | `addSingleResult` sets `m_collisionObject` and `m_closestHitFraction = 0` and returns 0: the first blocker is enough | the room test. **Do not change `RoomRayResultCallback` itself:** `movementsolver.cpp:120` uses it to find the ground under an actor and needs the nearest hit |
| **G. Sight cache without a lock per question** | `mtphysics.cpp`, `getLineOfSight`; `physicssystem.{hpp,cpp}`, `LOSRequest` | order the two actors with `std::minmax`, search by raw pointers, build the entry only on a miss; the constructor and `operator==` go | the cache is emptied when actors go: `mStale` and the age stay |
| **H. "Was touched" flags** | `object.{hpp,cpp}`, `mtphysics.hpp` | **skip.** OT3-2113 (`c9d63c97e`) solved the same thing our way | all of ours |

**Order:** A and B first (they act on every step of every actor), then E, F, G, then C and D. One commit each, so that a wrong one can be taken out alone.
**Effort:** a day and a half for A to G, half a day of tests. Two rebuilds: engine and sim peer.
**Tests that must still pass:** `interiorrooms`, `onewayroom`, `simpeerroomwater`, the friendly-fire tests of finding 961, `apps/openmw_tests/mwphysics/testasyncphysics.cpp`. New: one for each of B, C and D that the callback refuses the body it should and still meets the rest.
**Proof:** `phases=` (OT3-1825) has the physics time of the browser; for the sim peer s1770 with 30 bots, before and after. Upstream says 20-40% less physics time; ours is unknown, since our callbacks do more.
**Risk:** the sim peer decides every fight. A wrong early refusal means people walking through walls or arrows without a hit, so this goes in **after** the Christmas release, with a playtest.

## Ranked

| # | MR | what | web | effort | risk | P |
|---|---|---|---|---|---|---|
| 1 | !5501 (+!5678, !5691) | remove the refraction RTT: refraction from an opaque colour/depth copy | yes, CPU win | L | look at waterline | **P1**, own note `upstream-refraction-rtt-removal.md` |
| 2 | !5509 | sampler uniforms set once per program, not one `osg::Uniform` per stateset (62% of all uniform entries in their fixture) | yes; WebGL2 mainly | M | low | **P1**, feeds OT3-1510 |
| 3 | !5536 | drop empty post-processing uniform stacks from `State::UniformMap` | yes, both | S | low | **P2** |
| 4 | !5532, !5554 | terrain preloading with lead time near cell borders; preload around a static camera | yes | S / M | low | **P2** |
| 5 | !5499 | cache sound file heads so sound starts do not wait for storage | yes, loading | M | medium (VFS) | **P3** (audio, not graphics; for whoever owns OT3-1502) |
| 6 | !5470 | wider LOD range test for active-grid object paging (#9252) | yes, look | S | low | **P2** |
| 7 | !5401 | NiLODNode ranges no longer overlap (#8134: double-drawn LOD meshes) | yes, look + draws | S | low | **P2** |
| 8 | !5690, !5596, !5695, !5652 | animated alpha in transparent depth; alpha controllers win over spell alpha; every NiUVController texture unit animated; particle affectors on saved particles at load | yes, look | S each | low | **P2** bundle "NIF correctness" |
| 9 | !5636, !5608, !5689 | night sky rotation from game time (deterministic, right direction); vanilla moon phases/visibility; moon texture LOD bias (sharper moons) | yes, look | S each | low; sky rotation is per client, now consistent between friends | **P2** bundle "sky vanilla" |
| 10 | !5512 | terrain normals blended additively for post-processing (#9428) | only if pass normals are on (off on the web) | S | none | P3 |
| 11 | !5739 | AMD: fog shader division by zero when fog start == end | yes: WebGL2 on AMD/ANGLE-D3D could hit it | S | none | **P2** (cheap insurance, check our fog.glsl) |
| 12 | !5442 (+!5549) | in-game shadow settings | partly: our shadow tier is URL/tier driven | M | medium | P3 |
| 13 | !5548 | spell projectiles make water ripples (#9302) | yes, look | S | none | P3 |
| - | !5515 | share light-list statesets between nodes lit by the same lights (8% faster in a busy market) | **already ours**: `getLightListStateSet` cache, OT3-1049 view key (`lightmanager.cpp:617`). Compare their key (`RefMatrix*` + light ids, one slot) with SG1 (OT3-1513) when that lands | - | - | - |
| - | !5678 | strict depth test for water (#8853, sun glare cut at horizon) | the bug needs `GL_DEPTH_CLAMP`; WebGL2 has no `GL_ARB_depth_clamp`, so `DepthClampCallback` (`water.cpp:488`) is off. Take it with !5501 only | S | - | - |

Not worth it: the OSG-ownership refactors (!5609, !5610, !5622, !5625, !5626, !5672, !5676), the "renderer-agnostic"
interfaces (!5700, !5707, !5709: groundwork for upstream's future GPU renderer, worth watching but they would
conflict with our WebGPU backend), fixed-function state removal (!5461, !5465, !5467/!5479, !5449, !5481: we already
run shaders only; !5481 moves material state, which our WebGPU slot path reads: check before any later port that drags it in), ESM4/OpenCS items.

## Notes per item

- **!5509 sampler binding.** We intern sampler uniforms (`shadervisitor.cpp:860`, `ShaderManager::getSamplerUniform`),
  so the pointer is shared, but each stateset still lists them and OSG's `applyUniformList` walks them for every
  leaf. Upstream removes them from statesets and sets them once per linked program (`SamplerProgram`). That shrinks
  exactly the walk UA1 (OT3-1510) targets: do it first or with UA1; parity is the WebGPU slot path, which binds
  textures by slot and does not read those uniforms (check `wg_leaf.hpp`). Saving: a share of UA1's 2.5-3 ms on
  WebGL2, small on WebGPU.
- **!5536 empty uniform stacks.** Post-processing's canvas pushes and pops temporary statesets; OSG leaves empty
  entries in the map that every later `State::apply` walks. We run the post canvas every frame (AA pass, rank 3), so
  this is a small, safe win on both renderers (OSG-side behaviour, code in `components/fx` / `postprocessor`).
- **!5532/!5554 terrain preload.** Near a cell border, prediction used the live grid's hysteresis and started late;
  the fix removes hysteresis from prediction and aborts a stale preload. On the web, chunk loads come over
  `/mwdata` streaming, so lead time matters more than on desktop: fewer hitches at crossings
  (`perf-local-map-rtt-cell-crossing.md` is the same moment). Measure with the cell-crossing frame time.
- **!5470, !5401 LOD.** Active-grid paging picked the wrong LOD (visible pops near the player); overlapping
  NiLODNode ranges draw two LODs at once (extra draws, z-fighting). Both one-file fixes.
- **Sky bundle.** Sky rotation used real time since start, so two friends see different star fields and a reload
  jumps it; upstream uses game time. With per-character rest clocks (phases) each client's game time is its own,
  which is the intended look. Moon LOD bias matches the vanilla sharp moon without shimmer.
- **!5739 fog.** `fogEnd == fogStart` divides by zero; WebGL2 on Windows goes through ANGLE/D3D11, where NaN
  handling differs. Our interior fog (rank 6, OT3-1194) changes fog distances, so take it before that.

## Suggested order (OT3-1530; !5501 is OT3-1529)

One "upstream S bundle" engine bake: !5536, !5470, !5401, !5739, the NIF bundle, the sky bundle (all small, each with
an upstream test or screenshot); then !5509 with UA1; then !5501 behind `?norefr`, with a LOOK CALL screenshot set.
Each cherry-pick should keep upstream's author and MR number in the commit message (GPL-3.0, same licence as ours).

## Port checklist for OT3-1530 (pass 89, diffs fetched and dry-applied)

Pass 89 fetched each MR's diff (`gitlab.com/OpenMW/openmw/-/merge_requests/<n>.diff`) and ran
`git apply --check --directory=openmw` against the OpenTES3 tree (`eaa66e035`). Paths below are under `openmw/`.
"Clean" means the upstream diff applies as is; keep upstream's author and MR number in the commit.

| MR | applies | files (ours) | what to do | web conflict / note |
|---|---|---|---|---|
| !5401 NiLODNode overlap | clean | `components/nifosg/nifloader.cpp` (+64: `RemoveLodOverlapVisitor`, run on the loaded tree) | cherry-pick | none; nifloader's 3 web markers are elsewhere. WebGPU draws what the cull keeps, so it gains the same draw cut |
| !5470 active-grid LOD | include hunk fails only | `apps/openmw/mwrender/objectpaging.cpp:813, :935` (two `LODRange{ smallestDistanceToChunk, higherDistanceToChunk }`) | hand-port: add `#include <limits>`; before the loops `const LODRange lodDistances = activeGrid ? LODRange{ 0.f, std::numeric_limits<float>::max() } : LODRange{ smallest…, higher… };`, use it at both sites | upstream's context has `#include <type_traits>`, ours does not; nothing else differs |
| !5739 fog div by zero | fails: different file | `files/shaders/compatibility/fog.glsl:17` | **ours never divides**: `stateupdater.cpp:188` sets `osg_Fog_scale = range > 1e-4 ? 1/range : 0`. But then start == end gives **no fog at all**, where upstream (and vanilla) give full fog past `start`. Port the behaviour, not the diff: `float fogValue = gl_Fog.scale > 0.0 ? clamp((dist - gl_Fog.start) * gl_Fog.scale, 0.0, 1.0) : step(gl_Fog.start, dist);` | the exponential branch (`:15`) still divides by `end - start/2` (zero only if end == start/2; leave it). Take before OT3-1194's interior fog distances. WebGPU: check its fog WGSL takes the same scale uniform |
| !5690 animated alpha in transparent depth | fails | (`depthclipped.vert`) | **not applicable**: it multiplies by upstream's `uniform float alpha` (spell/actor alpha), which our tree does not have (`grep 'Uniform("alpha"'` = 0); the bug came in after the fork | skip |
| !5596 alpha controllers win over spell alpha | fails | (`animation.cpp:1862`) | **not applicable**: removes OVERRIDE from the same post-fork `alpha` uniform; our root-VFX block has no such uniform | skip |
| !5695 every NiUVController unit | fails | `components/nifosg/controller.cpp:333-376` | **already correct here**: our `setDefaults` shares one `TexMat` across units (desktop), and OT3-924's `#ifdef __EMSCRIPTEN__` loop sets `osg_TextureMatrix<unit>` for every unit (the shader path the web uses). Upstream's fix undoes a post-fork per-unit change. Port only its unit test (`apps/components_tests/nifosg/testcontroller.cpp`) as a guard | do not take the code hunk |
| !5652 particle affectors on saved particles | clean | `components/nifosg/nifloader.cpp` (`applyToSavedParticles`, GrowFade/Color affectors at load; the manual `partsys->update(0.0)` moves after the programs) + test in `testnifloader.cpp` | cherry-pick | none textual. Look check: saved particles (smoke, ash motes in prebuilt .nif) appear at load at their right size/alpha instead of popping in on frame 2 |
| !5636 star rotation from game time | clean | `apps/openmw/mwrender/sky.cpp` (~543, ~568), `sky.hpp` (drops `mAtmosphereNightRoll`) | cherry-pick | game time is the client's own (per-character rest clock under phases): friends in different phases may see different star angles, which is right; same phase = same sky. sky.cpp's web blocks (`:360`, `:374`, OT3-923 clouds) are untouched |
| !5608 vanilla moon phases/visibility | one hunk fails | `apps/openmw/mwworld/weather.cpp`, `weather.hpp`, `mwrender/sky.cpp`, test `apps/openmw_tests/mwworld/testweather.cpp` | the failing hunk only adds `safeDivide()` beside `calculateStormDirection`, whose signature differs (ours: `const std::string&`, upstream: `VFS::Path::NormalizedView`); insert `safeDivide` by hand, the rest (945 added lines, mostly the test) applies | weather.cpp has no web markers. Moon phase follows each client's game day: same per-phase note as !5636. Biggest item of the bundle; review the test, not the whole diff |
| !5689 moon texture LOD bias | clean | `apps/openmw/mwrender/skyutil.cpp:575-` (`setLODBias(-0.75f)` on `mPhaseTex`, `mCircleTex`) | **a no-op on the web**: our OSG patch skips `GL_TEXTURE_LOD_BIAS` under `__EMSCRIPTEN__` (`deps/src/osg/src/osg/Texture.cpp:2042`, not a WebGL2 pname), and WebGPU samplers have no bias either. Port as a shader bias instead: `files/shaders/compatibility/sky.frag:46-47` (`paintMoon`) `texture2D(diffuseMap, diffuseMapUV, -0.75)` and the same on `maskMap` (fragment-shader bias is valid in GLSL ES 3); WebGPU needs no extra code: the moon is drawn by the baked `sky.frag` (pass 90 below; naga 30.0.1 emits `textureSampleBias` for the 3-argument lookup) | keep the C++ line too (desktop parity, harmless) |
| !5532 preload without hysteresis | clean | `apps/openmw/mwworld/cellpreloader.cpp` (~397: abort a stale terrain preload when the grid set changes), `scene.cpp` (~1145: `getNewGridCenter(predictedPos, nullptr)`) | cherry-pick first | scene.cpp has 32 web markers but none in these hunks. An aborted preload drops an in-flight `/mwdata` stream read: check the StreamFS miss count in s1549 does not rise |
| !5554 preload around a static camera | clean **after !5532** (except `apps/openmw_tests/CMakeLists.txt`, add `mwworld/testpositioncellgrid.cpp` by hand) | `mwrender/camera.cpp/.hpp`, `renderingmanager.cpp`, `cellpreloader.cpp`, `scene.cpp`, new `mwworld/positioncellgrid.cpp` | cherry-pick after !5532 | measure with s1549 (cell crossing) before/after: this is the one item whose win is a number, not a look |

Net bundle: 7 cherry-picks (!5401, !5652, !5636, !5608 with one hand hunk, !5532, !5554 with a CMake line, !5689 plus
the shader bias), 2 hand ports (!5470, !5739 as a behaviour change), 1 test-only (!5695), 2 skipped (!5690, !5596).
One engine rebake covers all of it; look checks: stars and moons at night (two clients, same phase), a scene with
NiLODNode meshes, a fog transition with start == end, and s1549 for the preload pair.

## Pass 90: the WebGPU sky/moon path, and the exact shader-side LOD bias spec (OT3-1530, !5689)

**How the sky reaches WebGPU (traced end to end).** There is no special sky path in WebGPU. `sky.cpp`/`skyutil.cpp`
are untouched (`wasm-build/webgpu/osg/osg_wgpu_bridge.cpp:30-34`): the bridge only special-cases osgParticle
systems (weather) and the sun's `osg::QueryGeometry` occlusion grids. Every other sky drawable (atmosphere, night
atmosphere, clouds, the two moons, sun, sun glare) is an ordinary drawable recorded through the generic leaf path
(`wgpu_scene.cpp`, the program lookup by the GLSL program's two source hashes, then pipeline/bind groups per draw).
Its shader is the baked `sky` program:
1. `permutations.mjs:251` `program('sky', { ...STEREO, ...SKY_TEXMAT }, 'sky')` (or the `?shaderlog=1` capture) puts
   the GLSL the engine hands WebGL into the corpus: `ShaderManager`'s GLES rewrite of `compatibility/sky.frag`.
2. `wgsl-bake.mjs`: `glslang -E` -> `wgsl-prep.mjs` (splits `sampler2D diffuseMap/maskMap` into texture + sampler
   pairs, rewrites every use as `sampler2D(tex, smp)`) -> `glslang -V` -> naga 30.0.1 (`fetch-shader-tools.sh:24`)
   -> WGSL, validated twice.
3. At run time the moon draw uses the sky program with `pass == PASS_MOON` (a uniform), units 0/1 = `mPhaseTex`,
   `mCircleTex` (`skyutil.cpp:553-554`). Its sampler is `SamplerDesc` (`scene_logic.hpp:550`), which has **no**
   LOD bias field (WGPUSamplerDescriptor has none either), so a `setLODBias` cannot reach WebGPU through state.

**Verified: naga already translates a GLSL bias.** A 3-argument `texture(sampler2D(t, s), uv, -0.75)` through the
repo's own pinned tools (`glslang -V` then `naga --keep-coordinate-space`, the bake's flags) gives
`textureSampleBias(dt, ds, _e5, -0.75f)` and passes naga's WGSL validator. Uniformity is not a concern:
`paintMoon` is reached by `if (pass == PASS_MOON)` on a uniform, the same control flow the existing implicit-LOD
`textureSample` calls already pass in. So **one GLSL edit serves both renderers**; nothing to write by hand in WGSL
and nothing in the bridge.

**Spec SB1 (moon LOD bias, both renderers).**
- `openmw/files/shaders/compatibility/sky.frag:47-48` (`paintMoon`):
  ```glsl
  vec4 phase = texture2D(diffuseMap, diffuseMapUV, @moonLodBias);
  vec4 mask = texture2D(maskMap, diffuseMapUV, @moonLodBias);
  ```
  with `@moonLodBias` a define (`-0.75`, upstream's value; `0.0` restores today), set where the sky program's
  defines are built (`sky.cpp`, the `"sky"` shader request) and added to `permutations.mjs`'s sky define map, or
  simply the literal `-0.75` if no switch is wanted. Fragment-stage bias on `texture()` is valid GLSL ES 3.00;
  `ShaderManager` leaves `texture2D(` with three arguments to the GLES prelude's `texture2D -> texture` mapping
  (only the `Lod/Proj` variants are rewritten at `shadermanager.cpp:230-232`), check the captured source once.
- Keep upstream's C++ `setLODBias(-0.75f)` on `mPhaseTex`/`mCircleTex` when cherry-picking !5689 (desktop parity;
  on the web it is inert) but **not both on desktop**: if the shader bias ships, drop the C++ line or the bias
  doubles on a desktop build. For this repo (web only) take the shader bias, skip the C++ line.
- WebGPU: rebake the WGSL corpus (`wgsl-bake.mjs`; sky.frag's hash changes, so the manifest entry is new). Expect
  the sky fragment module to show two `textureSampleBias` calls; `grep -c textureSampleBias` on the baked sky
  module is the cheap check.
- Effect needs mipmaps: bias only moves the mip choice. The moon textures (`tx_*moon*`, `tx_mooncircle*`) come
  through `ImageManager` as DDS with mip chains, so the bias applies; on a texture with no mips it is a no-op.
- Cost: none measurable (two samples already taken). Risk: slightly more shimmer on the moon edge at low
  resolution, which is upstream's accepted trade. Look check: both moons at night, GL2 and WebGPU side by side.
- Priority P2, rides the OT3-1530 sky bundle and its one engine rebake.
