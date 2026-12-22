# OT3-1233 blood on the ground: implementation plan (pass 162, notes only)

Source item: `archive/effects-blood-hit-splats.md` BL6 (P3, LOOK CALL). Look call text: `look-calls.md`
("OT3-1233 blood on the ground"). This is the plan only; no diff exists yet. Nothing is built until the
maintainer says yes on the look call, and the shipped default stays **off on every tier** even then.

## Summary

A small engine-side pool, `MWRender::BloodDecals` (new `apps/openmw/mwrender/blooddecals.{hpp,cpp}`), owned by
`RenderingManager`, that keeps at most **24 flat textured quads in one `osg::Geometry`** (one draw call, one
state set), each placed on the ground under a landed hit, given a random rotation and size, and faded to nothing
over 20 s; the oldest is reused when the pool is full. It is triggered by one new optional key on the existing
`openmw.vfx.spawn` options (`groundDecal = true`), which `spawnBloodEffect` in the combat script sends next to the
spray it already spawns, so every path that shows blood today (own hits, `puppet.lua`'s predicted hits and the
`MP_Stats` drop path, single player) gets the decal for free and nothing new is sent over the network. The state
set copies `RippleSimulation`'s (blend on, depth write off, `PolygonOffset`, transparent bin), which already draws
correctly on **both renderers**: the WebGPU bridge maps `osg::PolygonOffset` to `depthBias` (`scene_logic.cpp:433`,
`osg_wgpu_bridge.cpp:802`). So there is no new WGSL and no new omwfx. Estimate: **about 1.5-2 days** including the
setting, the page flag and the static test (down from 2-3: the pool and the renderer plumbing already exist in the
ripple code).

## What vanilla Morrowind does on a hit (and what we have today)

- **Records:** the Fallback ini / GMST-like fallback keys `Blood_Model_0..2` (`BloodSplat.nif`, `BloodSplat2.nif`,
  `BloodSplat3.nif`) and `Blood_Texture_0..2` (`tx_blood`, `tx_blood_white`, `tx_blood_gold`), validated in
  `components/fallback/validate.cpp:99,240`. The actor record's `bloodType` (0 red, 1 white for skeletons, ghosts,
  liches; 2 gold "metal sparks" for centurions) picks the texture.
- **Look:** two short `NiParticleSystemController` sprays per model, 0.13-0.33 s emission, 0.67-1.0 s total, alpha
  blended, then gone. **Morrowind never left anything on the ground.** The textures are 64x64 DXT3 soft blobs
  (red alpha-weighted colour 87,20,19, mean alpha 5%, peak 136/255): usable as a decal only with an alpha gain.
- **Today in OpenTES3:** `files/data-mw/scripts/omw/combat/local.lua:246` `spawnBloodEffect(position)` picks the
  model at random, takes the texture from `bloodType`, and sends the global `SpawnVfx` event with
  `mwMagicVfx=false, particleTextureOverride, useAmbientLight=false`; the global script calls
  `openmw.vfx.spawn` (`apps/openmw/mwlua/animationbindings.cpp:300-335`) which queues
  `World::spawnEffect` -> `EffectManager::addEffect`. Multiplayer callers: `scripts/mp/puppet.lua` (own predicted
  hit, and the drop that follows your own swing, lines ~1142). BL1-BL3 (blood placement, direction, friends' hits)
  are separate tickets (OT3-1202/1210/1220); this plan rides on whatever position they produce.

## Dependencies, re-checked after OT3-1220 (pass 167, 2026-12-04, head 21b579166)

- **OT3-1220 (BL3, friends' and NPCs' blows) is in code** (pass 164 body-point fallback, pass 166 `21b579166`
  exact point): the peer's `companion.lua` onHit keeps `attack.hitPos`, the next health-dropping
  `ActorStatsDynamic` carries `hit={x,y,z}` (server `boundHitPos`), and `puppet.lua` MP_Stats sprays there
  (`puppet.lua:1156-1158`), body point (`othersBloodPos`) as the fallback. Unproven until a bake + sweep.
- **The blow's own player already sprays at the engine's contact point:** the predicted hit
  (`puppet.lua:449`, `attack.hitPos`) and the confirming drop after your own swing (`lastSwingPos = attack.hitPos`,
  `puppet.lua:505`, sprayed at `:1154-1155`). So local and watcher now use the *same* kind of point: the engine's
  `hitPos` (the local engine for your own blow, the peer's engine for everyone else's).
- **OT3-1202 (BL1) is NOT done.** That point is still computed the old way (`combat.cpp:939-945`:
  `resultPos + dirToActor * halfExtents.y`, X-axis jitter, mesh translation ignored), i.e. on the collision box's
  plane, up to 1-2 m off long creatures. OT3-1220 relays that point faithfully, it does not move it. The upside:
  BL1 is now one fix in `combat.cpp` (plus `projectileHit`) that corrects the blood for the striker *and* every
  watcher at once, provided the engine and the peer ship together.
- **For this plan:** the ray-down in `BloodDecals` starts from the spray point, so with BL1 unfixed a stain from a
  flank blow on a guar lands ~1 m beside it. Keep the order: BL1 first, then BL6 (this plan). BL3's dependency is
  satisfied in code.

## What OpenMW upstream has

No decal system. Upstream OpenMW (0.48-0.49 and master) has only the vanilla sprays and the water ripple pool
(`RippleSimulation`, an osgParticle system of flat quads on the water plane). Blood decals exist only as mods for
the original engine (MWSE "blood splatter"/"blood decals" style) which OpenMW cannot run; OpenMW-Lua mods that try
it spawn static meshes as world objects, which in our multiplayer world would be **server objects** and therefore
wrong here (see Multiplayer). Projected decals (deferred or box-projected) are not possible in OpenMW's forward
renderer without a depth prepass read; we do not need them for a flat, short-lived stain.

## Design choice: flat quad on a ray hit, not a projected decal

| option | cost | look | both renderers | chosen |
|---|---|---|---|---|
| A. flat quad at the ray's hit point, oriented to its normal | 1 draw, 24 quads, no new shader | good on floors and terrain; a slope gets the normal; corners overhang slightly | yes (ripple state set) | **yes** |
| B. box-projected decal (depth read in fragment) | new shader both sides, a depth texture copy | wraps steps and rocks | needs WGSL + GLSL and a depth copy on WebGPU | no |
| C. spawn a mesh as a world object via Lua `world.createObject` | server-side object, persists, saved | heavy, wrong | n/a | **no, never** (would be sent to the peer, saved, shared) |

Overhang of A on uneven ground is hidden by keeping quads small (8-16 units, 11-23 cm) and by discarding a hit
whose normal is steeper than 40 degrees (walls, stair risers: no decal).

## Files and functions

1. **New `apps/openmw/mwrender/blooddecals.{hpp,cpp}`** (pattern: `ripplesimulation.cpp`):
   - `BloodDecals(osg::Group* parent, Resource::ResourceSystem*)`; `void add(const osg::Vec3f& pos,
     const osg::Vec3f& normal, std::string_view texture)`; `void update(float dt)`; `void clear()` (on cell change,
     from `RenderingManager::notifyWorldSpaceChanged` / `removeCell`, like the effect manager).
   - Storage: fixed arrays of 24 slots `{pos, normal, angle, size, age, texIndex}`; one `osg::Geometry` with 96
     vertices (4 per slot), `DYNAMIC` data variance, a `DrawElementsUShort` of 144 indices; dead slots get alpha 0
     and zero size (no reallocation, constant draw). Updating = rewrite the vertex and colour arrays and `dirty()`;
     on `update` skip all work when no slot is alive (the node mask goes to 0, so the draw disappears too).
   - Textures: red/white/gold differ per hit, but one draw needs one texture. Use **one 3-cell strip** built at
     first use: the three `Blood_Texture_n` DDS images blitted into a 192x64 RGBA texture (CPU, once), slot UVs
     pick the cell. Fallback when an image is missing: the cell stays transparent and the decal is skipped.
   - Per slot: angle `U(0, 2pi)`, size `U(8, 16)` units, colour = (1,1,1,a); a(t) = `gain * (1 - smoothstep(14, 20, t))`
     with `gain = 4.0` (the textures' mean alpha is 5%, so x4 gives a readable stain at peak 0.53 and a soft edge).
     Gold (type 2) is **not** given a decal (sparks leave no stain; matches the look-call text "Dwemer constructs and
     ghosts keep their own effects"); white (type 1, skeletons and ghosts) is skipped for the same reason.
     So in practice the strip carries red only, and the other two cells exist for a later call.
   - State set: copy `ripplesimulation.cpp:57-79` (blend on, `AutoDepth` write off, `PolygonOffset` -1/-1 or the
     reversed-Z sign, `TRANSPARENT_BIN`, cull face off), but **lit like the ground**: material ambient and diffuse
     (1,1,1), emission 0 (ripples use emission 1; blood must darken at night, Finding 4 of the archive note).
     Node mask `Mask_Effect` so it follows the effect visibility rules and is excluded from shadows and reflections
     (also set `Mask_Effect` out of the water reflection and refraction masks, which it already is).
2. **`RenderingManager`**: own `std::unique_ptr<BloodDecals>`, create it only when the setting is on at boot or
   first turned on; `addBloodDecal(const osg::Vec3f& hitPos, int bloodType)` casts **one ray** with the existing
   `castRay(origin, origin - (0,0,150), ignorePlayer=true, ignoreActors=true)` (`renderingmanager.cpp:1099`); no hit
   within 150 units (mid-air, over a chasm, over water: a hit whose node is the water surface is rejected) -> no
   decal. Call `update(dt)` from `RenderingManager::update`.
3. **`World::spawnEffect` / `MWBase::World`**: no signature change. Instead, **`animationbindings.cpp:316`** reads
   `bool groundDecal = options->get_or("groundDecal", false);` and `int bloodType = options->get_or("bloodType", 0);`
   and in the same queued action, when `groundDecal && Settings::game().mBloodDecals`, calls
   `MWBase::Environment::get().getWorld()->getRenderingManager()`-equivalent through a new tiny
   `World::addBloodDecal(pos, bloodType)` (one-line forward; `World` already reaches `mRendering`). Document the two
   keys in the vfx API doc comment.
4. **`files/data-mw/scripts/omw/combat/local.lua` `spawnBloodEffect`**: add `groundDecal = true, bloodType =
   record.bloodType` to the options. Harmless when the setting is off (the C++ side ignores it). Lua runner test:
   the options table carries both keys (stub `core.sendGlobalEvent`).
5. **Setting:** `[Game] blood decals = false` in `files/settings-default.cfg` (line ~260 section) and
   `components/settings/categories/game.hpp` (`mBloodDecals`). Read once per frame is not needed; read at the
   queued action.
6. **Page flag (`play/index.html`, the settings block near the edgeaa lines ~3685):** `?blooddecals=1|0` writes
   `blood decals = true|false` for one boot (QA, A/B). **No tier writes it**, before or after a yes; a yes adds only
   an Options checkbox (Lua settings page `omw/combat` or the Video page: a one-line `settings` entry), so it stays a
   player opt-in, as the look call promises.

## Multiplayer and per-character

- **Purely cosmetic and local.** The decal lives in the client's scene graph only. It is never an object, never
  sent to the gateway or the peer, never saved, never in a phase. The peer (headless) builds without a render
  manager path being hit: the Lua option is read in `animationbindings.cpp`, and the headless peer has no
  `RenderingManager`-backed `addBloodDecal` (guard with the same null check `spawnEffect` uses on the peer; add it
  if missing, and the static test checks the guard text).
- **A friend's hit:** each client shows the decals of the blood it shows. Today that is only your own blows
  (archive Finding 3); after BL3 (OT3-1220) friends' and NPC-vs-NPC blood appear and the decal follows
  automatically. Two friends standing over the same fight see roughly the same stains, not identical ones (random
  angle and size, ray from each client's own hit position): acceptable for a 20 s cosmetic, no sync wanted.
- **Phases:** an NPC that exists only in another character's phase is not drawn for you, so you get no blood and no
  decal from it. Correct by construction.
- **Anti-cheat / trust:** nothing changes; no new message.

## Frame cost

- One extra draw (transparent bin), 24 quads max, alpha-blended, small on screen. Fill: a 16-unit quad at 3 m is
  about 30x30 px at 1080p; 24 of them at once is < 0.1% of the screen. CPU: one ray per landed hit (a few a second
  in a fight; `castRay` is a scene intersection on the render thread, ~0.05-0.2 ms in a dense interior on the
  laptop, more on low-end laptops); 96-vertex rewrite per frame only while one is alive.
- **A750:** unmeasurable (< 0.05 ms GPU). **Integrated GPUs (UHD 620 class, the low tier):** < 0.1 ms GPU; the ray
  is the larger cost; cap at one ray per 100 ms per client (drop extra decals) to bound it in crowds.
- Memory: one 192x64 RGBA texture (48 KB) plus 96 vertices. Download: nothing (the textures are already in the
  player's BSA; the demo has `tx_blood` in its own data or the decal is skipped).

## Risks

- **Z-fighting / shimmer at distance** on terrain: the polygon offset fixes floors (as ripples prove); if terrain
  shows it, lift each quad by 0.5 units along the normal as well.
- **Floating stains on uneven ground** (quad corners over a step edge): small size and the 40-degree normal limit;
  accept the rest (it fades in 20 s).
- **Sorting** with other transparent effects: the whole pool is one drawable, so it sorts as one; stains under a
  spray may draw over it for one frame. Negligible.
- **WebGPU:** the ripple state set is the precedent; risk is low, but the proof below takes a frame on both.
- **Look:** the maintainer's call. It is not Morrowind; that is why it is default off with no tier opt-in.
- Rebake needed (C++ and the combat Lua are in `openmw.data`); no peer rebuild (peer never renders).

## Static test (`server/test/blooddecals.test.ts`, modelled on `edgeaa.test.ts` / the 1359 plan)

Skips when `openmw/`, `play/`, `wasm-build/` are absent (peer image rule). Checks, each failing on today's tree:
1. `blooddecals.cpp` exists; its pool constant is `24`; the fade constant is 20 s; it uses `PolygonOffset`,
   `setWriteMask(false)` and `TRANSPARENT_BIN`; it sets node mask `Mask_Effect`; no `new osg::Geometry` inside
   `add(` (no per-hit allocation).
2. `animationbindings.cpp` reads `groundDecal` and `bloodType` and checks the `blood decals` setting before calling
   `addBloodDecal`.
3. `renderingmanager.cpp` `addBloodDecal` casts one downward ray of 150 units with actors ignored and rejects a
   normal steeper than 40 degrees (regex on the cosine constant `0.766`).
4. `local.lua` `spawnBloodEffect` options contain `groundDecal = true` and `bloodType`.
5. `settings-default.cfg` has `blood decals = false`; `game.hpp` declares it.
6. Page: run the settings block with `withPageFns` for `?blooddecals=1` (writes true), `?blooddecals=0` (false), and
   no flag (writes nothing) on every tier.
Plus the Lua runner case in step 4 of Files.

## Proof after a bake (scenario, not part of this ticket's code)

A short scenario on the demo or retail: `?blooddecals=1`, hit a rat on a flat floor three times, screenshot the
floor under it 1 s after the last hit (mean red in a box under the rat higher than a `?blooddecals=0` control frame),
and again 25 s later (back to the control within tolerance). Same on WebGPU. Log the pool's alive count via the
existing test hooks if one is cheap; otherwise the frames are enough.

## Order

After a "yes in principle" on the look call (look-calls.md, the "content the original did not have" batch):
write the diff (`~/opentes3-work/gfx-diffs-combined/look-OT3-1233.diff`) against the current head, check it applies
with the other look diffs, then the maintainer decides whether to merge. Best after BL1 (OT3-1202, still open) so the
stain lands under the body; BL3 (OT3-1220, friends' hits) is in code since `21b579166`.
