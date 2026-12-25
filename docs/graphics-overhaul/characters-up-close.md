# Characters and NPCs up close (pass 276, OT3-1065, notes only)

> **Rebuild (pass 328): overruled, step 3.** Section 7 puts skinning on the GPU last; the maintainer has ordered it. Its numbers stand: 1.5 to 2 ms at 30 people, and most of what a person costs is scripts, animation and movement, which the rebuild does not touch.

> **Corrected in pass 338:** the game's hair is solid, not cut out (281 of 306 shapes): C3 and the row "Hair alpha" below have nothing to act on. [`faces-hair-clothes-counted.md`](faces-hair-clothes-counted.md).

The most common fidelity complaint about Morrowind is faces and bodies: low-poly heads, 256px face
textures, seams at the neck and wrists, flat lighting on skin, hair cards with hard cutout edges.
This note says what we render now, what a browser can realistically add, what can and cannot be
hosted, the cost per tier and a priority. No code changes come from it.

## 1. What we render now (from code and page settings)

| Area | Now | Evidence |
|---|---|---|
| Heads/bodies | Vanilla retail meshes and textures (or the free demo's) streamed from `/mwdata`; no replacer | textures roadmap note section 3 |
| Skinning | **CPU**. `SceneUtil::RigGeometry::cull` recomputes positions, normals and tangents per actor per frame in the cull traversal (double-buffered geometry), then re-uploads the VBO. No GPU skinning path in our build | `openmw/components/sceneutil/riggeometry.cpp:138-200` |
| Lighting model | Already **per-pixel on everything** (`force per pixel lighting = true`), so actors get the same PPL as statics | `play/index.html:3949`, `objects.frag:81` |
| Lights per actor | Up to `max lights = 32` (`?maxlights=`) within `maximum light distance = 8192`; the per-object cut (OT3-1071) applies to actors too | `play/index.html:3921-3922` |
| Face ambient | Cell ambient plus `minimum interior brightness = 0.25`; no rim or sky term on skin, so faces in dark interiors are flat grey-brown | `play/index.html:3950` |
| Specular | Only with a specular map (`@specularMap`); vanilla heads have none, so eyes and lips are matte | `objects.frag:58` |
| Hair alpha | Alpha-test; `antialias alpha test = true` turns it into alpha-to-coverage **only when MSAA is on**, and MSAA is off by default (SSAA and edge AA are the AA paths) | `play/index.html:3951-3956, 2576, 4031` |
| First-person arms | The same rigged hand/forearm parts with a viewmodel depth uniform (pass 'boot-shader-variants'); same CPU skinning | `boot-shader-variants.md` |
| Actor shadows | Interior actor shadows: OT3-1178 asked "off, or aimed from the dominant lamp". Decided **off** (DECISIONS-PENDING row 21): vanilla look, saves 0.5-1.2 ms per interior frame on the A750 (1.5-3 ms iGPU), and aiming needed new code. Exteriors keep sun shadows on actors per tier | `DECISIONS-PENDING.md:61,144` |

## 2. Upgrades a browser can carry

Ordered by value for cost. "Rebake" = engine C++ or shader change (shaders are in `openmw.data`).

1. **Skin rim + sky/hemisphere ambient on actors only (C1).** A small `@actorSkin` define in
   `objects.frag` for actor-flagged geometry: wrap lighting (`(NdotL + w)/(1 + w)`, w ~0.3) as a
   cheap subsurface stand-in, plus a faint rim term scaled by the ambient colour. Fixes the "grey
   clay" faces in interiors without new assets. Cost: ~6 ALU per actor pixel, nil on low (gate off),
   one more program variant per lit actor program (+10-40 ms boot on A750, see boot-shader-variants).
   Risk: low; toggle `?skin=0`. Needs rebake. **P2.**
2. **Eye/lip specular without maps (C2).** Vanilla head meshes name their eye shapes
   (`Tri Left Eye`/`Tri Right Eye` style sub-meshes in `b_n_*_head_*.nif`); a load-time material tag
   gives them a fixed glossiness so eyes catch the light. Must check per race mesh naming on the
   retail data first. Cost: nil per frame. Risk: odd glints on beast races. Rebake. **P3.**
3. **Hair edges: alpha-to-coverage needs MSAA (C3).** With SSAA the cutout is smoothed by
   supersampling already on high; on mid/low hair stays hard. Options: (a) MSAA x2/x4 on high only
   once the `?aa=4` water/sky resolve regression check passes (comment at :3954); (b) hashed/dithered
   alpha + TAA is out (no TAA). Cost of (a): +10-20% fill on high. Page only if (a). **P3.**
4. **GPU skinning (C4).** Move the RigGeometry palette to a uniform/UBO array and skin in
   `objects.vert` (OpenMW upstream has discussed it; not merged). Win is CPU: a crowded Vivec/Balmora
   scene with 30-60 visible actors spends real main-thread time in skinning plus VBO re-uploads,
   which hurt more on wasm (no SIMD-heavy path, single render thread). Quality is unchanged (same
   4-bone weights). Cost: L effort, morph (head lip-sync) still CPU, WebGPU path needs the same.
   Risk: medium (every actor). Measure first: add an `actorSkin` CPU timer to the existing frame
   profile before deciding. **P2 as a perf item, not a look item.**
5. **Actor shadows from the nearest lamp (OT3-1178 aim).** Stays dropped: one shadow-casting point
   light per interior means cube or spot maps, +1-3 ms, and it changes the vanilla look. Revisit
   only after HDR (row 31) and SSAO (row 32) ship; SSAO already grounds actors in interiors for free
   at that point. **Do not.**
6. **Normal/gloss maps for skin (C5).** The generated-maps path (row 34) would apply to heads too;
   generated normals from 256px face textures look like noise. Exclude actor heads from
   `__genNormals` (or level 1 only). **P2, a guard on row 34**, not a feature.

## 3. Licences: what can and cannot be hosted

- **Better Heads, Better Bodies, Robert's Bodies, Westly's Pluginless Head Replacer, the Hi-Res
  face/hair packs:** no recorded redistribution licence; their pages ask not to reupload, and several
  derive from Bethesda meshes. **We cannot host them** on play.opentes3.com, the CDN or in
  `openmw.data`. The fact that a player owns Morrowind does not license us to serve a mod.
- **Can host:** our own shader work (C1-C4), material tags (C2), and any original-art head/body set
  under CC0/CC-BY/MIT with the licence recorded (none known today with retail-race coverage).
- **Player-local replacer folder** (the player loads their own mod folder into the browser VFS, as
  the textures roadmap's row 5): no hosting exposure, single player clean. Online, body replacers
  change silhouettes only on that player's screen (cosmetic, but a body mod with different hand
  bones could desync first-person attachments). **Product call for the maintainer**; not decided here.

## 4. Cost per tier (estimates, A750 / iGPU)

| Item | low | mid | high |
|---|---|---|---|
| C1 skin wrap+rim | off | +0.05 / +0.2 ms | same |
| C2 eye gloss | on (free) | on | on |
| C3 MSAA hair | off | off | +0.5-1 / n.a. ms |
| C4 GPU skinning | saves CPU on all tiers (unmeasured; expect most on crowded cells) | | |
| C5 gen-normals head exclusion | n/a | guard | guard |

## 5. Recommendation

**Top: C1, a skin wrap + rim/hemisphere term for actors only, on mid/high, `?skin=0` to switch
off.** It is the cheapest visible change to the faces players complain about, needs no assets and
no licence, and stays Morrowind. Second: put a CPU timer on RigGeometry skinning before choosing C4.
Keep OT3-1178 off. Hosting Better Heads/Bodies: no. A player-local replacer folder: maintainer call.

## 6. Draft (pass 277)

C1 is drafted as `~/opentes3-work/gfx-diffs-combined/skin1-wrap-rim.diff` (6fed9714a877), OT3-1736, DECISIONS-PENDING row 38.
The seam is the actor's scene graph, not NIF tagging: `NpcAnimation::updateParts` already knows which parts are the head and which are race
body parts (`ESM::BodyPart::MT_Skin`), and equipment never goes through that path. Those part nodes get a `skinAmount` uniform
on a shallow copy of their state set, so cached templates are never touched. Creatures with red blood (`mBloodType == 0`) get 0.6 on their object root.
NIF skinning (`RigGeometry`) was rejected as the signal: heads are rigid or morph geometry, and skinned armour would be picked up too.
`[Shaders] actor skin` becomes the global define `actorSkin` (WGSL corpus x2), the page writes it from `TIER.skin` (mid/high), and `?skin=0|1` overrides it.

**Pass 279: r2, no define.** `~/opentes3-work/gfx-diffs-combined/skin1-wrap-rim-r2.diff` (a1a289207500) replaces the pass 277 draft.
The `actorSkin` define and `ACTOR_SKIN_VALUES` are gone. objects.frag branches on `skinAmount > 0.0` under `PER_PIXEL_LIGHTING`, a uniform
branch that costs nothing for non-skin draws. The setting now only gates `MWRender::setSkinAmount`: when it is off, every draw keeps the scene root's 0.
`permutations.mjs` is untouched, and `expandAll()` gives a corpus key list identical to head (195 keys, 533 sources). It
**adds 0 WebGPU permutations**. `git apply --check` is clean on e9037927d, syn-hooks are ok both ways, and `node --check` is ok.

## 7. A crowd of 30 people: what it costs, and what makes it cheaper (pass 323)

**What one person costs now.** Live, 216 hours, hotfix 13 (**measured**): 25-27 draws a person, 15-19% of all draws with 4 to 12 people in view. Frame time against
people in view, session by session: 0.48, 0.54, 0.88 and 0.97 ms of main-thread time a person, in the four sessions where the fit explains 29-56% of the changes.
Never more than 13 people outdoors and 15 indoors were in view, so **30 people have not been seen live**: at the same rate they are +14 to +29 ms a frame, which is
30 fps lost to people alone.

**Where it goes.**

| part | a person | known how |
|---|---|---|
| draws, 25 at 3-5 us | 0.08-0.13 ms, about the same again with shadows | from the same fits; the shadow half is not measured |
| skinning on the CPU: 1,122 of 2,298 vertices, 10 of 23 shapes | 0.036 ms natively on the laptop, est. 0.05-0.07 in the browser | measured with the engine's loop and OSG's matrices; counts from all 3,041 retail NPCs as dressed |
| the rest: scripts, animation, AI, movement and collision | **0.3-0.7 ms** | what is left |

So the scene is **not** where a crowd costs most. This changes two older plans:

- **OT3-1114, one draw per texture for an NPC's body: drop to P3.** Its own gate said "build it above 25% of the draws, drop it below 10%"; live says 15-19%. It would
  halve the draws (23 shapes share 12 textures, median) and save 11 x 3-5 us = 0.03-0.06 ms, but the joined body must then be skinned on the CPU: +0.02 ms
  native, 0.03-0.04 in the browser. **Nothing is left.** It is worth it only after GPU skinning.
- **GPU skinning (C4): P3** as a frame-time item. At 30 people it saves 1.5-2 ms. It is 2-3 weeks of work and touches every shader.

**What makes a crowd cheaper, in order:**

1. **Scripts on people: landed, not live.** `puppet.lua` crossed into the engine 18-34 times a frame a person, now 1-5 (OT3-2038, finding 710); the once-a-second jobs no longer
   fall in one frame (OT3-2063); the combat music script asks once (OT3-2116).
2. **Upstream's Lua and Bullet work** (!5506 drafted as `up-5506-lua.diff`, !5790): both aim at exactly these two parts ([`upstream-rendering-since-fork.md`](upstream-rendering-since-fork.md)).
3. **Animate people far away less often.** `Animation::runAnimation` moves the bones of everybody in range (7,168 units) and `RigGeometry::cull` skins everybody in view, on every
   frame. Beyond 1,500 units a person is under 80 pixels tall at 1080p: every second frame there, every third beyond 3,000, each person on their own frame.
   *The server's positions still apply every frame*, so nobody slides or lags; only the pose steps. **Not** for anyone who is fighting, casting or being hit, for the
   player's target, or for friends in the party: a friend's swing must look the same to everybody. How much it saves is not known: it depends on `upd` and on how many stand far off. Engine, a day and a half,
   P2 **after** the `phases=` numbers say that animation (`upd`) is worth it.
4. **People's shadows:** on mid and high each person inside the shadow distance is drawn again. Past 1,500 units one merged, unanimated body would do. P3.

**Measure first:** scenario s1770 (30 bots in Seyda Neen) is in the running proof of `0bc4bf81a`, and that build has `phases=` (OT3-1825). Read `lua`, `upd`, `phys` and `rend` with
and without the crowd before anybody builds step 3.

**First-person hands.** They are a few more skinned shapes for one person, well under 0.1 ms (estimate); no cost worth cutting. Their look is C1 (skin, landed on every tier, `686222f47`).
**Faces:** 0.14 units a texel, the sharpest surface in the game ([`textures-sharper-up-close.md`](textures-sharper-up-close.md)); a sharper texture would gain little, so OT3-1111 stays P3.
