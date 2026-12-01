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
