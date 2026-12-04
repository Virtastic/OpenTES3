# Actors invisible after a cell reload (OT3-1453): the alpha paths, read in code

Pass 68 (2026-12-04), notes only. Question from the coordinator: can an actor be left at alpha 0, fully faded or
in a ghost state after its cell unloads and loads again? Pass 67 (`actors-translucency-invisibility-chameleon-ghosts.md`)
found that every see-through actor goes through `Animation::setAlpha`. This note follows each way into that call,
and the one way around it, across a load screen. The player report, s1481 and the renderer suspects (WebGPU kept
draws) are in `docs/sp-with-friends/070-invisible-aggro-reentry.md`. That work is not repeated here.

## What draws an actor see-through (the code)

- `CharacterController::setVisibility(v)` (mwmechanics/character.cpp, about line 2937) is the only caller of
  `Animation::setAlpha` for actors. It computes `alpha = min(v, inv * cham)`, where:
  - `inv` is **0.05 for any non-player actor with an Invisibility *modifier*** (0.25 for our own player). The base
    magnitude is ignored (bug #3555), so an `activeSpells:add` counts and a Lua `activeEffects:modify` base does not.
  - `cham` is `clamp(1 - Chameleon/100, .25, .75)` when Chameleon is non-zero. This counts base and modifier alike.
    The ghosts use it at 75, which gives 0.25.
  - `v` is the range-edge fade from `Actors::updateVisibility` (actors.cpp, about line 1502).
- `Animation::setAlpha` (animation.cpp, about line 1940) adds or removes the `TransparencyUpdater` cull callback on
  `mObjectRoot`.
- The one way around setAlpha is `setNodeMask(0)` on the base node, set by the out-of-range gates (actors.cpp,
  about lines 1522 and 2307).

## Candidate paths

| # | path | can it survive a load screen? | verdict |
|---|---|---|---|
| A | **A stale `TransparencyUpdater` StateSet.** `StateSetUpdater::applyCull` pushes its StateSet onto the cull visitor and pops it again. It never stores it on the node (statesetupdater.cpp, lines 41-58). A cell unload drops the actor's `Animation`. The reload builds a new one with `mAlpha = 1` and no updater. `setObjectRoot` (a model rebuild) removes the callback and adds it to the new root, and `mAlpha` stays consistent. | no | ruled out |
| B | **The range-edge fade or a node mask of 0.** Both are computed again **every frame** for every actor in `mActors`, from the player position and the sim anchors (`nearestSimDistanceSqr`). `addActor` skips the first computation on a teleport frame, which leaves the actor visible, and the next frame sets it. A client has no anchors, so the player alone decides. s1481's probe `far` flag agrees. | no (it corrects itself within one frame) | ruled out |
| C | **The ghost fade (ghosts.lua, CHAMELEON 75).** This applies only to the client-local ghost copy (`world.createObject`, in `byObj`) and to other players' bodies (`players`). It never touches our solid copy of the NPC. When the LINGER (1.5 s, ghosts.ts) ends during our load screen, `MP_GhostActorEnd` sets `ending`. `stepAlpha` does nothing on an invalid object, and `tick` calls `removeGhost` when `not valid(g.obj)`. The worst outcome is that a remove the engine refused leaves a **copy** in the cell store with its Chameleon 75 base kept in its CreatureStats. It would come back with the cell, drawn at 0.25 and no longer tracked by Lua. That is an extra translucent body, not a missing enemy. | only as a leftover translucent copy | not the report; a minor side finding (below) |
| D | **Relayed visible magic (`MP_ActorEffects`, #296).** This is **the only path that can leave our solid copy at alpha 0.05.** The holder diffs the visible effects (invisibility, chameleon, ...) every equipment beat and sends only **add** and **remove** (actors.lua, about lines 802-821). The server relays them to whoever is in the cell (worldstate.ts `ACTOR_RELAY_EVENTS`). There is **no snapshot for someone who arrives late.** The client applies them only while the body is an attached puppet (`puppetActors[refKey]`, actors.lua about line 1501). Leaving the cell runs `detachActorPuppetsInCell`, which clears `puppetActors`, but **the spell added through `activeSpells:add` stays on the NPC's stats** in our cell store. A **remove** sent while we are away is then dropped. While the cell is inactive the copy's own timer does not run, because ActiveSpells only update for processed actors. So we come back to an Invisibility modifier still applied, and `setVisibility` draws the enemy at **alpha 0.05**, which looks exactly like "invisible" while it still fights. The copy was also added with the spell record's **full** duration, not the time left, so it can outlast the holder's effect even without a load screen. | **yes**, until the copy's own timer runs out after we return | **the most likely engine-side cause** of an enemy that is invisible but still attacks |
| E | **A ghost Chameleon on a recycled object.** `byObj` and `ghostObj` are keyed by `obj.id`, and `retired` keeps the `byObj` row until retry.lua removes the object. A new actor cannot take a ghost's id while the ghost is still alive, and `players` reads Chameleon only from bodies `playerObjOf` returns. | no | ruled out |

### What limits D

The vanilla AI never casts Invisibility or Chameleon, and never drinks them either: `spellpriority.cpp`, about
line 242, rates both at 0. The holder's NPC gets one only from a script (`AddSpell`/`Cast` in an MWScript), an
on-touch or on-target spell a player cast on it, or a Lua mod on the peer. Constant-effect items and abilities are
left out of the relay (`temporary and not fromEquipment`). So D explains an enemy that **had** one of these effects
(a scripted ambush NPC, or a player's own custom touch spell). It does not explain a plain bandit. For a plain enemy
the WebGPU kept-draws suspect in finding 070 stays first. The two are separate, and both need a bake to prove.

### Side finding from C

A ghost copy whose `remove()` keeps failing would come back with the cell, drawn at 0.25 and untracked. The
fix belongs with retry.lua: remove it when the cell loads again, or zero its Chameleon base before the remove.
This note does not file a ticket for it, because nothing has shown it happening.

## Repro recipe for D (an outline the coordinator can turn into a scenario, for example s1481 part `fx`)

1. Retail world, managed peer, phase tables on. Use one client, A, and the cave variant from s1481 (Addamasartus,
   `tanisie verethi`).
2. A pulls her with a single `hitn:` blow, so the peer holds her in combat.
3. **On the peer**, give her a temporary visible effect with a known duration. Either use a peer test hook, the same
   way the s990 hook proposed in pass 67 would, applying
   `types.Actor.activeSpells(npc):add({id='<custom invisibility 20 s spell>', effects={0}})`, or cast a 20 s
   on-touch Invisibility spell from A. Wait one equipment beat, then check that A's engine shows the modifier:
   a probe for `activeEffects:getEffect('invisibility').magnitude > 0` on A's copy (actors.lua path).
4. While it lasts, A goes out through the door. On the peer, **dispel** it (`activeSpells:remove`) and wait for
   the relay. The server log shows the `ActorEffects` remove going to nobody in the cell.
5. A comes back within 5 s.
6. **Check:** A's copy has an Invisibility magnitude of 0 and a draw alpha of 1. This needs a probe that reads
   `Animation::getAlpha` or the effect magnitude, because s1481's current checks (row present, enabled, not far,
   pose fresh) **all pass** with an actor drawn at 0.05. Then save the frame facing her.
7. The expected result on today's code: magnitude > 0 and alpha 0.05 until the copy's own timer runs out (about
   the full duration measured from the add, plus the time A was away).

A variant without the dispel: an effect of 5 s on the holder, with A away for 10 s, shows the full-duration and
frozen-timer half of D.

## The fix direction (for the ticket that comes from this, not done here)

- When a puppet attaches, the holder sends the **full** set of visible effects (the add list against an empty
  set), and the client **drops** every relayed `activeSpells` entry the holder did not name. The simplest way to
  do that is to clear relayed spells (caster == obj, the marker the relay uses) on `MP_Detach`.
- Send the time left (`sp.durationLeft`) with an add, so the copy expires with the holder.
- s1481 gains an alpha or magnitude check (step 6), so "visible" means drawn opaque and not just present.

Cost: client Lua only (engine rebake for `openmw.data`), with no frame cost. The risk is low: a missed re-add
only shows an invisible enemy as solid.

## Priority

P1 as a correctness item if the coordinator confirms D with the recipe (an invisible enemy that still hits is
severe), otherwise P3. Not a graphics overhaul item: it belongs with OT3-1453 and OT3-1063.

---

# Part 2 (pass 69, 2026-12-04): the WebGPU kept-draws suspect, read in code

Finding 070 names a second suspect: WebGPU's kept draws (OT3-1029 rounds 11-13, `wasm-build/webgpu/wg_keep.hpp`,
`osg/osg_wgpu_bridge.cpp` `keepDraw` / `KeepSlot`, `Scene::drawKept` in `wgpu_scene.cpp`) and the arena's geometry
caches. The question: can an actor rebuilt after a cell reload be in the scene graph but missing from the WebGPU
draw list?

## Verdict: no, not through the kept draws or the geometry caches

Every path read fails safe: it draws the leaf in full or draws it from a record of that very drawable. None of them
drops a leaf the cull visitor emitted.

## Evidence (code)

| # | mechanism | what the code does | can it hide a rebuilt actor? |
|---|---|---|---|
| K1 | **Where records live** | The `KeepSlot`s are members of the drawable's own `RecorderCallback` (`mKeep[8]`, bridge about line 4130). `RecordingCullVisitor::apply(Drawable&)` installs a new callback on any drawable that has none (about line 4631). A cell reload builds a new `Animation`, new drawables and new callbacks, so every slot starts empty (`record.valid = false`). The old callbacks die with their drawables (`~RecorderCallback` drops any pending replay). No table is keyed by a drawable address that could outlive the drawable. | no |
| K2 | **A miss draws in full** | `WgRenderLeaf::render` (about line 4556) returns early only when `keepDraw` returns true, and `keepDraw` returns true only after `Scene::drawKept` has **issued** the draw. Every refusal (`miss`, a failed `drawKept`, overflow, no slot, a readback callback, a type other than `osg::Geometry`/`TerrainDrawable`) returns false, and the leaf then applies its StateSet and calls `_drawable->draw()`. There is no "skip" verdict. | no |
| K3 | **Skinned bodies** | `RigGeometry::cull` applies the cull visitor to its inner double-buffered `osg::Geometry` (riggeometry.cpp line 154). So that geometry is the leaf and keepable. Its vertex array's modified count moves every frame it animates, so `geometryStamp` differs, the check refuses, and the full path draws it (`Backoff` only rate-limits *recording*, never the draw). | no |
| K4 | **Address reuse (ABA) in the scene caches** | `vertexBuffers`/`indexBuffers` are keyed by `&geometry` / `&primitiveSet`, but both are `observer().watch`ed (bridge lines 1624, 1665). Deletion calls `Scene::forgetObject`, which erases the entries, frees the arena range at submit and bumps `recordEpoch`. A new geometry at a recycled address finds no entry and uploads. The version also mixes each array's pointer and modified count. | no |
| K5 | **Records pin what they compare** | A slot holds `ref_ptr`s to every StateSet, attribute, uniform and array it compares by address (`pins`, `geometryPins`), so a compared address cannot be reused while a record names it (wg_keep.hpp `check`, comment at line ~575). Program relinks invalidate through the link epoch. | no |
| K6 | **Slot key collisions** | The slot key is (chain structure, camera, not yet used this frame). A drawable drawn twice in one frame with the same key gets a second slot. All 8 slots busy returns null, and the leaf draws in full. | no |

### The weak spots found (none removes a draw)

- **W1, a shared callback.** `keepStamp` is memoised **per callback per pass**. If two drawables shared one
  `RecorderCallback` (a shallow `osg::Drawable` copy copies `_drawCallback`), the second would read the first's stamp.
  It could then replay the first's geometry at its own matrices: a **wrong** mesh, never a missing one. Templates
  are cloned before they are ever culled, so no callback should be shared today. A `drawable->stamp` key would close it.
- **W2, in-place Material edits.** `attributeContent` hashes BlendFunc, Depth, CullFace, ColorMask and the others,
  but **not `MATERIAL`**. A kept draw would not see `TransparencyUpdater::apply`'s in-place `setAlpha`. This does not
  matter in practice, because of the next point.
- **W3 (cross-check with Part 1, D): on the web the runtime Material may never reach a shader.** The web build has
  no fixed-function state. ShaderVisitor turns the NIF's Material into **`osg_FrontMaterial_*` uniforms once**
  (shadervisitor.cpp lines 666-681). `TransparencyUpdater` (animation.cpp line 459) and `AlphaController`
  (controller.cpp line 505) change only the `osg::Material` **attribute**, and nothing on the web turns that into
  the uniforms (grep: no reader in `wasm-build/webgpu`, `components`, `apps`). If that read is right, `setAlpha(0.05)`
  on the web changes only the blend, the bin and `colorMode = 0`, and the actor stays at its NIF alpha (about 1).
  Path D would then show an invisible enemy **solid**, not invisible, **on both renderers**. This is unverified:
  it needs one frame of an Invisibility-ed NPC on WebGL2 (pass 67 batch item 28, specified in pass 92 for ghosts and the range edge: draft s1550; for an Invisibility-ed actor s1545's `invis` frame is the one to read). It is worth a ticket
  of its own, because the same gap would also make every NiAlphaController fade inert on the web.

## So what is left for "invisible but still fights"

- On the renderer side, if WebGPU loses the enemy at all, the cause is **outside** the kept draws: a pipeline or
  bind group that fails to build for the new drawable (`skip()` paths counted in `stats.skipped` /
  `missingModules`), or culling (occlusion queries, `gQueryGeometries`). Those paths fail the same way on first load
  as on a reload, so they would not be specific to a reload.
- `HARNESS_WGKEEP=0` (step 3 of finding 070) remains the cheap way to split the cases, and these notes predict it
  changes nothing.

## Repro outline, WebGPU only

s1481 today: every check is the engine's word, plus a saved frame with the **centre's colour statistics**
(`frameStats`, region 0.4/0.3/0.2/0.4). The file name carries `webgpu` when `SMOKE_GL` says so. That is **not a
drawn check**: nothing compares the frame with and without the enemy, and nothing counts the enemy's draws.

1. Bake `OMW_WEBGPU=1 TEST_HOOKS=1`. Run `HARNESS_RENDERER=both S1481_ONLY=chase,cave` with 1 lane and no retry.
2. **A pixel check:** in each `face:` step, take a frame stat with the enemy in view, then one with A turned 180 degrees
   (the same light, no enemy). Assert that the centre colour distance between the two exceeds a threshold learned on
   WebGL2. An enemy that is not drawn gives a near-zero difference.
3. **A draw check (needs a test hook, engine code, not this ticket):** a `TEST_HOOKS` counter in `RecorderCallback`
   that counts draws (kept and full) for the leaves under a named node (the enemy's `mObjectRoot`), exposed like
   `__omwWgpuPerf`. Assert more than 0 per frame after the return. It also tells kept draws (`keptDraws`) from
   full draws.
4. Repeat with `?wgkeep=0` (`HARNESS_WGKEEP=0`). The prediction from this note: the same result on both.

## Priority

The kept-draws suspect: P3 (demoted; the code read clears it). W3: P2 to verify (one frame), P1 if confirmed,
because it changes Part 1's verdict and every alpha fade on the web. W1: P4 hardening.

# Part 3 (pass 70): W3 settled by code read. It is real, on both renderers (OT3-1538, P1)

**Verdict:** a runtime `osg::Material` change reaches the shader only where code pushes it into the uniform by
hand. Only `MaterialColorController` does that. `TransparencyUpdater` and `AlphaController` do not, so on the web
their alpha never gets drawn.

Evidence, end to end:
- **The uniforms are set once.** `components/shader/shadervisitor.cpp` 666-681 (`#ifdef __EMSCRIPTEN__`) adds
  `osg_FrontMaterial_{emission,ambient,diffuse,specular,shininess}` to the drawable's stateset, with the NIF values
  from `reqs.mMaterial*`. `shadermanager.cpp` 299-310 rewrites `gl_FrontMaterial.x` to these flat names.
- **The attribute does nothing on GLES.** `deps/src/osg/src/osg/Material.cpp` 444-452: under GLES
  `Material::apply` only calls `state.Color(diffuse)`, the `osg_Color` constant vertex attribute. That covers
  geometry without a colour array. NIF actor meshes are lit through `gl_FrontMaterial`, not `osg_Color`.
- **The one controller that bridges it.** `components/nifosg/controller.cpp` 550-602:
  `MaterialColorController::apply` sets `stateset->getUniform("osg_FrontMaterial_*")` under `__EMSCRIPTEN__`. Its
  comment says why: without it the colours "stay frozen at their first-frame value".
- **The two that do not.** `AlphaController::apply` (controller.cpp 501-511) writes `mat->setDiffuse` only.
  `TransparencyUpdater` (apps/openmw/mwrender/animation.cpp 439-477) creates a new OVERRIDE Material in
  `setDefaults` and calls `setAlpha` in `apply`. It adds no material uniform. The only uniform it adds is
  `colorMode = 0` (OVERRIDE).
- **What the shader then reads.** In OSG's `State::applyUniformList`, and in the WebGPU bridge's copy of that rule
  (`wasm-build/webgpu/osg/osg_wgpu_bridge.cpp` `leafUniform`, about line 285), the parent's OVERRIDE `colorMode = 0`
  wins over the leaf. The leaf's own `osg_FrontMaterial_diffuse`, which still holds the NIF value, also stays in
  effect, because nothing overrides it. `getDiffuseColor()` (`files/shaders/compatibility/vertexcolors.glsl:26`)
  with colorMode 0 returns that NIF diffuse, whose alpha is about 1. The bridge never reads
  `StateAttribute::MATERIAL` (grep: no hit in `wasm-build/webgpu`), so WebGPU behaves the same as WebGL2.
- **Result:** after `setAlpha(a)` the mesh goes into the transparent bin with blending on, its vertex colours are
  dropped (colorMode 0), and it is drawn at NIF alpha, which is **solid**.

What it breaks (anything that goes through `Animation::setAlpha` or NiAlphaController):
1. **Invisibility** (alpha 0.05): the player, friends and NPCs are drawn solid. Part 1 path D now reads "drawn
   solid", not "drawn invisible".
2. **Chameleon** fades: these are solid too.
3. **Phase-ghost translucency, and the range-edge fade** (pass 67, `actors-translucency-invisibility-chameleon-ghosts.md`):
   both have no visible effect.
4. **Every NiAlphaController**: fading VFX, magic shells and fading meshes stay at their key-0 alpha.
5. Side effect: actors under a TransparencyUpdater lose their vertex colours, because colorMode is forced to 0
   while the material RGB is the NIF value, not the (1,1,1) that desktop uses. The tint can change slightly.

Fix spec (engine code, OT3-1538, not this ticket):
- In `TransparencyUpdater::setDefaults`, under `__EMSCRIPTEN__`, add OVERRIDE uniforms that mirror the desktop
  material: diffuse (1,1,1,a), ambient (1,1,1,1), emission 0, specular 0. In `apply()`, set the diffuse alpha.
- In `AlphaController::apply`, push the diffuse into `stateset->getUniform("osg_FrontMaterial_diffuse")`, as
  MaterialColorController does. Confirm the controller's stateset is the one ShaderVisitor wrote, and add the
  uniform if it is not.
- Pass 67's TR1 (an alpha-only uniform) is the alternative that avoids the colour override. Either way the change
  needs a rebake. These notes do not change the TR2/TR3 (depth) points.

One-frame proof (pass 67 batch item 28, specified in pass 92 for ghosts and the range edge: draft s1550; for an Invisibility-ed actor s1545's `invis` frame is the one to read): put an NPC centre-screen and record the frame stats. Call
`setAlpha(0.05)` (cast Invisibility, or use a TEST_HOOKS call), then take the stats again, then a third frame
with the NPC disabled. **Today:** frame 2 is close to frame 1 (solid). **Fixed:** frame 2 is close to frame 3.
Run it on WebGL2 and on WebGPU, and add Chameleon at 50% and one NiAlphaController VFX.

Priority: **P1** (OT3-1538). It is a gameplay visibility bug: the multiplayer Invisibility look is wrong, and
every alpha fade on the web is affected.
