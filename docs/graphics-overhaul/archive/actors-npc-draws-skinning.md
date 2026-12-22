> **Pass 323: the merge (OT3-1114) and GPU skinning are now P3.** Live, people are 15-19% of the draws, between this note's two gates, and the CPU skinning a merged body needs
> eats what the merge saves. Numbers and what helps a crowd instead: [`../characters-up-close.md`](../characters-up-close.md) section 7.

> Status (pass 81): the actor draw counter OT3-1108 is Shipped; its measurement (batch item 22, look-ab 1108) and OT3-1114 are still open.

# Characters: an NPC is 20-25 draws, skinned on the CPU, and an MMO has many of them

Area: characters / performance. Tickets: OT3-1074 (WebGL2 draw counter), OT3-248 (WebGPU rig
geometry), OT3-1029. Priority: **P1** (count the actors' draws; it may be the largest single share
of a town frame), **P1/P2** (merge each NPC's rigid body parts into one draw), **P2** (GPU
skinning), **P3** (higher-resolution heads).

## Current state

- **How an NPC is built.** `NpcAnimation` attaches one mesh per body-part slot to the skeleton.
  Read from the retail BSA (read-only scan, 2026-12-01), a Dark Elf male's parts are: head 1 shape,
  hair 2-3, neck 1, groin 1, and per side upper arm 1, forearm 1, wrist 1, upper leg 1, knee 1,
  ankle 1, foot 2, plus the skinned chest and hands from `b_n_dark elf_m_skins.nif` (7 skinned
  shapes in that file). **An unclothed NPC is about 22-25 shapes, each its own draw**; clothing and
  armour swap parts for their own meshes (of the 649 clothing NIFs, 159 carry a `NiSkinInstance`;
  of 509 armour NIFs, 75), so a dressed NPC lands in the same 20-30 range.
- **Shadows draw them again.** Actor and player shadows are on for every tier (`play/index.html`
  `[Shadows]`), so every NPC inside the shadow range (512-1024 units) is drawn a second time into the
  shadow map.
- **Skinning runs on the CPU, on the main thread.** `SceneUtil::RigGeometry::cull`
  (`openmw/components/sceneutil/riggeometry.cpp:138-242`): per skinned shape and frame it builds
  every bone's matrix, blends a matrix per influence group, transforms every vertex's position,
  normal and tangent, then dirties the arrays, so the whole vertex buffer is re-uploaded
  (`bufferSubData` on WebGL2; the WebGPU recorder rewrites its cached buffer once a frame,
  `docs/WEBGPU.md` OT3-248). The web has already vectorised the inner loop (`-msimd128` comment in
  the file). Rigid parts (head, hair, most limb pieces) are not skinned; they follow a bone's
  matrix.
- **How many actors a player sees.** The live telemetry line carries `actors=` (the client's
  active actors) and `puppeted=` (NPCs the peer moves): Seyda Neen on 2026-12-01 read `actors=11
  puppeted=36` and `actors=13 puppeted=39` (two sessions, read-only VPS logs). With
  `actors processing range` 7168 on mid/high (`play/index.html` TIER table: it also decides which
  actors are drawn) a town frame can hold 15-40 visible characters, other players' puppets included.
  **At 20-25 draws each that is 300-1000 draws, against the 1300-1700 of a whole town frame**: the
  same order as all the statics. Not measured: no counter separates actor draws today.
- **Textures** (DDS headers in the three BSAs): heads 132 at 256 px and 10 at 128 px, all DXT1
  with mips; hair 84 at 128 px DXT1, 11 at 128 px DXT3, a few at 64 and 256; body skins 64-256 px.
  So a face filling a third of a 1080p screen in dialogue is a 256 px texture magnified 2-3 times.
  Hair cards carry cut-out alpha (DXT1's 1-bit alpha, or DXT3); with no anti-aliasing on the web
  (`post-antialiasing.md`) their edges are the most aliased thing on a character (how each hair
  mesh's `NiAlphaProperty` draws them, test or blend, was not read).

## Improvement 1 (P1): count first

Extend OT3-1074's WebGL2 counter with a per-bin split (the engine knows which drawables belong to
an actor: `NpcAnimation`/`CreatureAnimation` subgraphs) or, cheaper, a TEST_HOOKS A/B: the same
s989 view with the actors hidden (a hook that clears the actor scene node's mask) and the draw
difference is the actors' share. Cutting `actors processing range` is not enough: player puppets
are exempt from it (`actors.cpp`, the page comment at the TIER table) and the page raises it to an
online floor. Add `actorDraws=` to the telemetry line. A day; the hook needs the next engine bake.

## Improvement 2 (P1/P2): one draw for an NPC's rigid body

The rigid parts are each attached to one bone, but they do not share one texture: a Dark Elf
male's body uses **12 distinct textures** (read from the NIFs' `NiSourceTexture` names: chest
`_c`, three hand textures, lower and upper arm `_la`/`_ua`, lower and upper leg `_ll`/`_ul`, feet
`_lf`/`_uf`, neck `_n`, and the shared `tx_b_n_generic_m_g00` groin), each 64-256 px DXT1. Two
steps:

1. **Merge per texture** at assembly (`NpcAnimation::updateParts`): every rigid part with the same
   StateSet becomes one geometry whose vertices carry the bone they hang from (a one-bone skin).
   Left and right limbs share textures (`_la` covers both wrists and forearms), so ~22-25 draws
   become ~12.
2. **Atlas the race's body textures** with the same DXT block copy the statics atlas uses
   (OT3-211, `meshes-alpha-atlas-drawcalls.md`: copies blocks, remaps UVs, no re-encode). Then
   the whole bare body is one draw, plus head and hair: ~3-4 draws per unclothed NPC. Clothing and
   armour parts join their own per-texture groups.

- Without GPU skinning the merged body must be skinned on the CPU every frame, which costs more
  than today's per-part bone transforms. The parts are small (tens to a few hundred vertices), so
  measure: it may still win on a CPU-bound frame where each draw costs more than a few hundred
  vertex transforms.
- Equipment changes (a player putting on a cuirass) rebuild the merged mesh: a one-off on equip.

**Cost:** 1-2 weeks (merge, rebuild on equip, the first-person arms excluded, s989 parity, a
crowd scenario like s850's 30 bots for frame time). **Risk:** browser: medium (a new actor render
path; enchant glow and the hit/blink effects attach to parts and must still find them).
Multiplayer: none for state; puppets and NPCs render through the same path, so it helps exactly
where an MMO has more actors than the single-player game. **Needs:** engine rebake.

## Improvement 3 (P2): skinning on the GPU

A vertex-shader skin path: per shape, a bone-palette uniform array (`mat3x4`, 3 vec4 per bone;
Morrowind skins stay well within WebGL2's guaranteed 256 vertex uniform vectors for the usual
20-40 bones per mesh, but check the largest creatures) and 4 bone indices and weights per vertex
as attributes, built once from `mData->mInfluences`. Removes the per-frame CPU transform and the
per-frame buffer re-upload for every skinned mesh; on WebGPU it removes the per-frame buffer
rewrite the recorder does today. Combined with Improvement 2, an NPC becomes a handful of draws with
no per-frame vertex work.

Upstream OpenMW keeps CPU skinning, so this is a web-side change in `RigGeometry`, the object
shaders (a skinning permutation) and the WG5 bake. Shadow, water-reflection and first-person
passes must use the same permutation. **Cost:** 2-3 weeks. **Risk:** medium (every animated thing:
NPCs, creatures, the player); parity with s989. **Needs:** engine rebake, WG5 bake.

## Improvement 4 (P3): faces

Heads are 256 px. Options without hosting assets: a mild sharpening filter applied only to head
and hair textures at load (CAS-like, from the player's own data), or nothing. Hosting upscaled
heads runs into the texture-pack licences (`upstream-openmw-community.md`): none found is hostable.
The cheapest visible win for characters is anti-aliasing for hair edges (`post-antialiasing.md`).

## How-to

Order: 1 (count) decides whether 2 is worth two weeks; 3 can follow 2 or go alone. Each engine
change is web-only (`#ifdef __EMSCRIPTEN__`), behind a setting that defaults off until its A/B
passes, and gets a line in `WASM_ADAPTATIONS.md`. A new setting goes into
`openmw/files/settings-default.cfg` and its `openmw/components/settings/categories/*.hpp`, or
`server/test/webgfxsettings.test.ts` ("every key the page writes is a real engine setting") fails.
Shader edits go into **both** trees: `openmw/files/shaders/...` and the copy the engine loads,
`fsroot/resources/shaders/...` (`server/test/shadingpop.test.ts` and `omwfxreserved.test.ts` scan both).

### 1. Count the actors' draws (P1)

1. `openmw/apps/openmw/engine.cpp`, inside the `#ifdef OMW_TEST_HOOKS` block (~1377-1505): a new
   `extern "C" EMSCRIPTEN_KEEPALIVE void omw_debug_hide_actors(int hide)` that clears (or restores)
   `MWRender::Mask_Actor | MWRender::Mask_Player` (`mwrender/vismask.hpp:29-30`) in the window
   manager's cull mask, the same way `RenderingManager::toggleRenderMode(Render_Scene)` does
   (`renderingmanager.cpp:712-723`: `wm->getCullMask()` / `wm->setCullMask()`). Leave the shadow
   pass's traversal mask (`renderingmanager.cpp:223`) alone: the second variant below isolates it.
2. `play/index.html`: a QA switch `?noactors=1` that calls `Module._omw_debug_hide_actors(1)` once
   the game runs (guard `typeof Module._omw_debug_hide_actors === 'function'`: release bakes have
   no hooks). Writes no setting.
3. `wasm-build/look-ab.mjs`: `PAGE_ONLY.noactors = [1]`; a new `TICKETS` entry `OT3-1074 actors`,
   weather clear, views `street`, `ground` plus a new `balmora` spot in `SPOTS` and a
   `balmora-street` view in `VIEWS` (pose from `drawup.mjs` `PLACES`: x -15263, y -12790,
   yaw -116.57, pitch 2.56; West Gash is already a forced-weather region); variants
   `high-glcount {glcount:1}`, `high-noactors {glcount:1, noactors:1}`,
   `high-noactors-noshadow {glcount:1, noactors:1}` plus `&noshadow=1` (add `noshadow` to
   `SETTING_OF`: `['Shadows','enable shadows', v => v==1?'false':'true']`).
4. Test: extend `server/test/lookab.test.ts` (the plan, the query, the switch reaching the page);
   `ci/capped.sh 4 -- npx tsx --test test/lookab.test.ts test/webgfxsettings.test.ts` in `server/`.
5. Run (TEST bake, idle box): `MEASURE_ON=1 MEASURE_LOOK_TICKETS=OT3-1074 SCENARIOS="s990" ...
   run-harness.sh`. Read `glDraws` per view: actors' share = high-glcount minus high-noactors; the
   shadow share = the difference of the two noactors variants against base. For a crowd, s850's crowd
   segment (`MEASURE_CROWD_BOTS=30`) gives the frame time to beat in step 2.
- **Pass/decide:** the counter armed on every boot (s990 fails otherwise). If actors are >= 25% of
  `glDraws` at balmora-street, do 2; under 10%, drop 2 and go to `perf-cpu-draw-calls.md`.
- **Cost:** players none (TEST_HOOKS only, never in a release bake). Needs a TEST engine rebake.

### 2. One draw per texture for an NPC's rigid parts (P1/P2)

1. New `openmw/apps/openmw/mwrender/actorbatch.{hpp,cpp}` (web-only), called at the end of
   `NpcAnimation::updateParts()` (`npcanimation.cpp:592`) and after every
   `addOrReplaceIndividualPart` (:787) that changes a part:
   - walk the part nodes `insertBoundedPart` (:715) attached; skip any part holding a
     `SceneUtil::RigGeometry` (already skinned), any part with an enchanted glow (`mGlowUpdater`,
     `SceneUtil::addEnchantedGlow` attaches to that node), lights, and first person
     (`mViewMode == VM_FirstPerson`);
   - group the rest by StateSet (texture + material + alpha); for each group build one
     `SceneUtil::RigGeometry` whose `InfluenceData` (`riggeometry.hpp:97-100`: `mBones`,
     `mInfluences`) has one `BoneInfo` per source bone and one weight-1 influence per vertex: a
     one-bone skin per part;
   - set the source part nodes' mask to 0 (keep them: hit flashes, glow and `getNode` lookups still
     find them), attach the merged geometry under the skeleton.
2. Atlas step (after 1 passes): run the merged body's textures through
   `SceneUtil::buildDxtAtlas` + `remapTexCoords` (`components/sceneutil/textureatlas.hpp:42-48`,
   the OT3-211 block copy, no re-encode); only for parts whose UVs pass `texCoordsInUnitRange`.
3. Setting `[Models] web actor batching = false` (default off) in `settings-default.cfg` +
   `categories/models.hpp`; page `?actorbatch=0|1` writes it (pattern of `?objshadow=`).
4. Tests: a host unit test of the grouping (parts in, groups and bone lists out) if the grouping is
   kept free of OSG state (a pure function in `actorbatch.cpp`), compiled the way
   `server/test/webgpu-logic.test.ts` compiles `wasm-build/webgpu/test/*.cpp`; `webgfxsettings`.
5. Harness: s990 with `actorbatch` in `SETTING_OF` and variants `high-glcount` /
   `high-actorbatch {glcount:1, actorbatch:1}` (the drop in `glDraws`); s989 with
   `MEASURE_AB_QUERY=actorbatch=1` (both renderers, parity must still pass: a missing or misplaced
   limb shows); s850 crowd segment with and without (`p95`, frames over 100 ms); s1280
   `DRAWUP_PLACES=seyda-street,balmora-street` (no `pop` findings on NPCs).
- **Pass:** glDraws at balmora-street fall by >= 40% of the actors' share from 1; s989 parity
  holds; s850 crowd p95 not worse; equip/unequip in s992's walk leaves no stale part.
- **Cost:** low tier gains most (CPU-bound); mid/high -1-3 ms CPU on a 30-NPC frame if the share
  is as estimated; memory +the merged vertex copies (tens of KB per NPC, < 2 MB for 40); download
  none. Engine rebake; WebGPU sees the same drawables (no WG5 change).

### 3. Skinning on the GPU (P2)

1. `openmw/components/sceneutil/riggeometry.cpp` `RigGeometry::cull` (:138-242): when the GPU
   path is on and the mesh has <= 64 bones, skip the CPU transform and the `dirty()` of the
   position/normal/tangent arrays (:232-236); instead write the bone palette (3 `vec4` rows per
   bone, `mat3x4`) into a per-RigGeometry `osg::Uniform` array `boneRows[192]`. Build once, at
   `setInfluenceData`, two `osg::Vec4Array` vertex attributes (4 bone indices, 4 weights; the top 4
   influences, renormalised) from `mData->mInfluences`.
2. `openmw/components/shader/shadervisitor.cpp` `ShaderVisitor::apply(osg::Drawable&)` (:949, the
   RigGeometry branch at :969): set `defineMap["gpuSkinning"] = "1"` and bind the two attributes at
   free locations; add `{ "gpuSkinning", "0" }` to `getDefaultDefines` (`shadermanager.cpp:1208`).
3. Shaders, both trees: `compatibility/objects.vert` and `compatibility/shadowcasting.vert`: an
   `#if @gpuSkinning` block that skins `gl_Vertex`, the normal and the tangent before
   `modelToClip`; the water reflection and first-person passes use the same programs.
4. Setting `[Shaders] web gpu skinning = false` + page `?gpuskin=0|1`.
5. WebGPU: add skinned permutations (objects with and without normal maps, shadowcasting) to
   `wasm-build/webgpu/permutations.mjs`; `bash wasm-build/webgpu/fetch-shader-tools.sh` (once),
   `node wasm-build/webgpu/permutations.mjs && node wasm-build/webgpu/wgsl-bake.mjs` (regenerates
   `wgsl/out`, gitignored, packed by `link-openmw.sh` on `OMW_WEBGPU=1`); the `boneRows` vec4 array
   needs no widening. `ci/capped.sh 4 -- npx tsx --test test/webgpu-wgsl.test.ts
   test/omwfxreserved.test.ts test/webgfxsettings.test.ts`.
6. Harness: s989 `MEASURE_AB_QUERY=gpuskin=1` at all three scenes (parity against WebGL2 and
   against a `gpuskin=0` run of the same bake: walking NPCs, the player's shadow); s992 (a puppet
   watched walking, night and interior); s850 crowd p95; s1280 `DRAWUP_PLACES=balmora-street`
   (no `jump`/`pop` on NPCs).
- **Pass:** parity holds, no `[gpu] wgsl miss`, crowd p95 better than CPU skinning.
- **Cost:** CPU: removes the per-vertex transform and the per-frame buffer upload of every skinned
  mesh on every tier (the WebGPU recorder's per-frame rewrite too); GPU +~40 ALU per skinned vertex
  (negligible, a few thousand vertices per NPC); memory +32 bytes per skinned vertex; download
  none. Engine rebake + WG5 bake.

### 4. Faces (P3)

Do `post-antialiasing.md` first (hair edges). If faces still read soft, reuse the load-time hook
of `textures-missing-mipmaps.md` (`ImageManager::getImage`, decode to RGBA8) with a path filter on
the head/hair textures (`textures/tx_b_n_*head*`, `*hair*`) and a mild unsharp pass before the mip
chain; A/B with s990 on a dialogue-distance view. Cost: memory ~0.35 MB per resident 256 px head as
RGBA8 + mips; engine rebake.

## Implementation spec (pass 57): rank 9 status and OT3-1114

**Status at `1d69b3510`.** OT3-1108 (the counter) is in (`67bed471d`, inside the hbada13b8 images): the cull
callback `ActorDrawCounter` (`apps/openmw/mwrender/objects.cpp:43-70`), `window.__omwActorDraws`, `?noactors=1`, the
telemetry's `actorDraws=`, and look-ab ticket `1108` (`high-glcount`, `high-noactors`, `high-noactors-noshadow`) in
s990. It has never run. OT3-1071 and OT3-1049 (the stable cut and the view-keyed cache) are in (`980a6a6b0`,
`components/sceneutil/lightcut.hpp`, `lightmanager.cpp:800-895`). So rank 9 is: **run 1108's A/B**, decide OT3-1114 on
its number, and add OT3-1191's cut classes.

**Gate for OT3-1114** (from the ticket): actors >= 25% of `glDraws` at `balmora-street` -> build it; < 10% -> drop it
(close as measured) and move to the CPU bundle; between -> step 1 only (per-texture merge, no atlas).

**OT3-1114 step 1 spec** (only if the gate passes). Lines at `1d69b3510`:

| piece | where | change |
|---|---|---|
| grouping (pure, host-testable) | new `apps/openmw/mwrender/actorbatch.{hpp,cpp}` (web only) | `groupParts(parts) -> groups`: in = (part id, StateSet key, bone name, vertex count, isRig, hasGlow); out = groups of >= 2 rigid parts with one key. Excludes RigGeometry parts, glow parts, lights |
| build | same file | per group one `SceneUtil::RigGeometry` with `InfluenceData` (`components/sceneutil/riggeometry.hpp:97-100`: one `BoneInfo` per source bone, one weight-1 influence per vertex set) |
| hook | `NpcAnimation::updateParts()` end (`npcanimation.cpp:592`) and after `addOrReplaceIndividualPart` (:787) changes a part | rebuild that NPC's batch; skip when `mViewMode == VM_FirstPerson` (:435/:515) |
| hide sources | the part nodes `insertBoundedPart` (:715) attached | node mask 0, kept for glow (`actoranimation.cpp:84/248/405`), hit flashes and `getNode` |
| switch | `[Models] web actor batching = false` (settings-default.cfg + `categories/models.hpp`), page `?actorbatch=1` | default off until the A/B |

- **Parity:** s989 `MEASURE_AB_QUERY=actorbatch=1` on both renderers (a misplaced limb fails parity); equip/unequip
  in s992's walk leaves no stale part; enchant glow still on the weapon.
- **Target:** `actorDraws` at `balmora-street` down >= 40% (22-25 -> ~12 per NPC); s850 crowd p95 not worse (the
  merged body is CPU-skinned: the risk to measure).
- **Risks:** a new actor path (glow, blink, first person); CPU skinning cost. Engine rebake, no WebGPU corpus change.
- **Harness run:** batch item 22 (`MEASURE_LOOK_TICKETS=1108`, runnable now) in `SESSION-LOG.md`, pass 57.

**Re-checked at 84a1a3eba (pass 96).** `riggeometry.cpp:138-242`, `riggeometry.hpp:97-100`, `objects.cpp:43-70`, `renderingmanager.cpp:223/:712-723`, `npcanimation.cpp:592`, `lightmanager.cpp:800-895`, `shadermanager.cpp:1208`, `textureatlas.hpp:42-48`, `vismask.hpp:29-30`: no commits since the spec, all hold. Risk added by tonight's OT3-1538: `animation.cpp` now puts five OVERRIDE `osg_FrontMaterial_*` uniforms on the TransparencyUpdater's stateset (82dc48752), and `nifosg/controller.cpp` clones the template stateset per instance for AlphaController (9f5cc2bc3). OT3-1114's merged rigid body must keep the actor-root stateset above the merged drawable (so the OVERRIDE still wins) and must not merge parts across instances; add s1545/s1546 (runtime alpha, two fades on one mesh) to OT3-1114's parity run. The per-instance clone adds StateSets only while a fade runs, so OT3-1108's counter is unchanged at rest. OT3-1546/1548/1549/1555: none.
