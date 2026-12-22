# OT3-1412 eyeshine at night: implementation plan (pass 173, notes only)

Look call text: `look-calls.md` ("OT3-1412 eyeshine"). This is the plan only; no diff exists yet. Nothing is
built until the maintainer says yes on the look call, and the shipped default stays **off** (page flag
`?eyeshine=1`, setting `[Shaders] creature eyeshine = false`) even then.

## Summary

Do **not** mask the creature diffuse textures. Instead a small engine-side helper, `MWRender::EyeShine`
(new `apps/openmw/mwrender/eyeshine.{hpp,cpp}`), attaches **two tiny camera-facing additive sprites** under the
head (or eye) node of the listed creature models, from a hand-checked table of node name + two local offsets per
model. A per-actor cull callback sets one uniform (`eyeShineAlpha`) each frame from three factors computed on the
CPU: night (sun/ambient), view angle (head forward vs. direction to camera) and a light behind the viewer (the
player's torch or any light within ~300 u of the camera). With alpha 0 the sprite geode is culled, so day costs
nothing. The state set is plain fixed-function-ish additive blend (`BlendFunc ONE, ONE`, depth test on, depth
write off, transparent bin), the same family the WebGPU bridge already maps (`wasm-build/webgpu/osg/osg_wgpu_bridge.cpp`
`Cache<osg::BlendFunc>` at line ~795). So the WebGPU side needs **no new WGSL** if the sprite uses the existing
unlit "objects" path with `colorMode emission`; if the bridge cannot take the per-draw uniform, the colour goes in
the vertex colour array (updated in the callback, 8 vertices) instead, which needs nothing new on either renderer.
Estimate: **about 2-2.5 days** (down from 3: no texture work, no shader in the hot object path).

## Which creatures (scan of the vanilla CREA records, pass 173)

Scanned every `CREA` `MODL` in Morrowind/Tribunal/Bloodmoon.esm and the matching NIFs in the three BSAs for head
and eye node names. Only animals that plausibly have a tapetum (night hunters/grazers) are in; undead, daedra,
dwemer machines, NPC-like races (goblins), insects (kwama, shalk is borderline) and fish are out.

| Model (`meshes\r\`) | Records | Head/eye node found in the NIF | Attach to |
|---|---|---|---|
| `nixhound.nif` | M 2 | `Bip01 Head` | head + offsets |
| `leastkagouti.nif` | M 5 | `Bip01 Head` (shares DuskyAlit textures: a texture mask would also hit alits) | head + offsets |
| `duskyalit.nif` | M 3 | `BBip01 Head` | head + offsets |
| `guar.nif`, `guar_white.nif`, `guar_withpack.nif` | M 4+1+3 | `Bip01 Head`, plus an `eye00` shape (`TX_Guar_eye.tga`) | `eye00` bound centre, else head |
| `durzog.nif`, `durzog_collar.nif` | T 3+2 | `BBip01 Head`, plus an `eyes` shape | `eyes` bound, split left/right by local X |
| `wolf_black/_red/_white.nif`, `undeadwolf_2.nif`, `hircinewolf.nif` | B 8+1+1+2+1 | `A_Bip01 Head` (wolf); undead wolf: out (undead) | head + offsets |
| `bear_black/_blond/_brown_larger.nif`, `hircine_bear_larger.nif` | B 4+3+1+1 | `BBip01 Head`, and a shape named `EyE?` | that shape's bound |
| `shalk.nif` (optional, beetle) | M 4 | `L_Eye`, `R_Eye` shapes | eye shapes directly; default **out** |
| `rust rat.nif`, `packrat.nif` (optional) | 17, 1 | to check | head + offsets; default out |

Notes from the scan: head node names are **not uniform** (`Bip01 Head`, `BBip01 Head`, `A_Bip01 Head`), so the
table keys by model basename and names the node; `Animation::getNode()` (`animation.hpp:453`) looks names up
case-insensitively, which covers the rest. Cliff racers have a `Head` node but are day fliers: out.

## Finding the eye positions cheaply

1. **Shape bound, where the NIF has an eye shape** (guar `eye00`, durzog `eyes`, bear `EyE?`, shalk
   `L_Eye`/`R_Eye`): at attach time take the shape's bounding box in head-local space; two eyes = the box split
   at local X 0 (or the two named shapes). No authoring.
2. **Head node + offsets for the rest** (nix-hound, kagouti, alit, wolf): one line per model in
   `files/data/eyeshine.json` (or a `static const` table in `eyeshine.cpp`): `{ model, node, left: [x,y,z],
   right: [x,y,z], size, tint }`. The offsets are read once from a still: spawn the creature in the CS-style
   preview (`characterpreview.cpp` already finds `Bip01 Head`, line 588), screenshot side and front, place the
   points. About half an hour per model, 5 models.
3. **Rejected: a texture-space eye mask** on the diffuse. It needs a mask texture per creature (licensing is fine,
   it is ours, but authoring is slower), a change to the objects shader in GLSL **and** WGSL (hot path for every
   object), and fails where textures are shared (least kagouti uses the DuskyAlit set; nix-hound is a single
   `.BMP`). The sprite approach touches only the listed actors.

## The look (shader / uniform)

- Sprite: 8x8 soft round dot (procedural in the fragment, or a 16x16 texture in `openmw.data`), world size
  `size` (default 2.5 u), billboarded via `osg::Billboard` or `AutoTransform(ROTATE_TO_SCREEN)`.
- Colour: green-gold `(0.55, 0.85, 0.35)` for canines/kagouti/alit/nix, amber `(0.9, 0.6, 0.2)` for guar/bear.
- `alpha = night * facing * lit`, clamped 0..1, all on the CPU in the cull callback:
  - `night = smoothstep(0.25, 0.05, sunLuminance)` (from `SkyManager` sun colour / weather ambient); interiors
    use the cell ambient luminance the same way, so a dark cave works too.
  - `facing = pow(max(0, dot(headForward, normalize(camPos - eyePos))), 8)`: a sharp glint only when the animal
    looks at the viewer; gone when it turns away.
  - `lit = 1` when the player holds a lit torch/light or any active light lies within 300 u of the camera
    and within 60 degrees of the view axis behind it; else 0.25 (moonlight).
  - distance fade: full to 2000 u, zero at 4000 u (also keeps it inside the fog, fog 24576 is far beyond).
- Night-only and view-dependent by construction; no post-process pass, no change to `objects.frag`.
- WebGPU: additive blend + depth test, no new WGSL if alpha rides in vertex colour. Check once with
  `?webgpu=1&eyeshine=1` that the bridge maps `BlendFunc(ONE, ONE)` (it caches BlendFunc; additive is used by
  magic vfx already).

## Files and functions

- `apps/openmw/mwrender/eyeshine.{hpp,cpp}`: table, `attach(Animation&, const std::string& model)`, cull callback.
- `apps/openmw/mwrender/creatureanimation.cpp` (constructor ~line 20, after the model and skeleton load): if the
  setting is on, `EyeShine::attach(*this, model)`. NPC animation is never touched (never NPCs).
- `components/settings/categories/shaders.hpp` + `files/settings-default.cfg`: `creature eyeshine = false`.
- Page (`index.html` settings block, like `?uwwobble=`): `?eyeshine=1|0` writes the setting for one boot.
- `CMakeLists.txt` for the new file (both native peer and wasm builds compile it; the peer is headless and never
  creates a CreatureAnimation, so no cost there).

## Cost

- Frame: at most ~20 listed creatures in view at night, 2 sprites each = 40 quads in ~20 draws (one geode per
  actor). Under 0.05 ms on the Arc; day = 0 draws. Could merge into one pooled geometry like OT3-1233 if draws
  matter on low tier; not needed at first.
- CPU: one dot product and a light scan per listed actor per frame (light list already gathered).
- Memory/download: one 16x16 texture (or none) and a ~2 KB table. **Needs an engine rebake**; no new game assets.

## Multiplayer and browser risk

- Purely client-side, cosmetic, no network, no sim-peer change. Every client sees it for every listed creature
  the peer drives (puppets use the same `CreatureAnimation`).
- Risk: glint through walls if depth test is off: keep depth test on. Risk: modded creatures with other models
  get nothing (table keyed by model) - correct by default.
- Risk: player-transformed werewolf (`wolf\skinnpc.nif`) is an NPC model path: excluded explicitly.

## Static test (`server/test/eyeshine.test.ts`, modelled on `underwaterwobble.test.ts`)

1. `settings-default.cfg` has `creature eyeshine = false` under `[Shaders]`.
2. `eyeshine.cpp` table lists exactly the in-scope models above, each with a node name, and excludes
   `skinnpc.nif`, undead and daedra models.
3. `creatureanimation.cpp` calls `EyeShine::attach` only behind the setting; `npcanimation.cpp` never does.
4. State set: `BlendFunc` additive, depth write off, depth test not disabled.
5. Page: `withPageFns` with `?eyeshine=1` writes true, `?eyeshine=0` false, absent writes nothing.
6. Skip cleanly when `openmw/` is absent (peer image build).

## Proof after a bake (scenario, not part of this ticket's code)

A night still (`?eyeshine=1`, 01:00, torch equipped) facing a nix-hound placed 600 u ahead shows two bright
pixels clusters in the head region that are absent with `?eyeshine=0`; the same at 13:00 shows none; the
creature turned 180 degrees shows none.

## Order

After OT3-1233 in the optional stack (independent files; no conflicts expected with 1237/1273/1288/1359/1350).
