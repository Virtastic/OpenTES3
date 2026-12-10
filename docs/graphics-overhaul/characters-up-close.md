# Characters and NPCs up close (pass 276, OT3-1065, notes only)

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
