# First person: the hands and the weapon sink into walls, and the player has no body in shadow or water

Area: actors and the camera (realism: the thing on screen the whole time a player is in first person). Priority:
**P1** for FP1 (a visible defect every melee player meets at the first wall, fixed for free), P3 for FP2-FP3. Read
2026-12-01 (twenty-second standing agent, pass 25) from the sources on OpenTES3 `2a3af2ba3`
(`openmw/apps/openmw/mwrender/npcanimation.cpp` 320-446 and 545-566, `renderingmanager.cpp` 215-232 and
1164-1190, `renderbin.hpp`, `components/sceneutil/depth.{hpp,cpp}`, `wasm-build/webgpu/scene_logic.cpp` 2242,
`play/index.html`'s settings block) and a scan of the retail data (the NPC collision box in `base_anim.nif`, the
weapon meshes of all 459 melee and ranged WEAP records of the three ESMs; scratch Python, nothing in the repo).
Related: OT3-922 (reverse-Z in the browser), OT3-1048 (shadow reach), `skin-hair-eyes-heads.md`,
`water-absorption-caustics-regions.md`, `aa-release-5-measured.md`.

## What the web build does

**FP1. No depth isolation for the first-person meshes.** Desktop OpenMW draws the first-person arms and weapon in
their own render bin (`RenderBin_FirstPerson` 12, after the transparent bin) through `DepthClearCallback`: it
switches to a proxy depth buffer, clears it, draws the arms, then writes their depth back into the scene's depth for
post-processing. The arms can never be hidden by the world. (That is upstream's answer to issue #1612, "first person
models clip through walls", reworked in #6078 so the post-processing still has a full depth buffer.)

The web build skips all of it (`npcanimation.cpp` 341-352, `#ifdef __EMSCRIPTEN__`): the FBO swap and `glClear`
raised `GL_INVALID_OPERATION` every frame under WebGL2, so the bin is drawn with depth writes on and **the same depth
buffer as the world**. The comment there names the trade-off ("the viewmodel can clip into very-close geometry") and
asks for "a WebGL2-legal depth-isolation path".

How close is very close, from the data:

- The player's collision box is the NPC box of `base_anim.nif`: half extents **29.28 x 28.48 x 66.5** units. Pressed
  against a wall face-on, the eye is 28.5-29.3 units from it (up to 41 at a corner).
- The first-person weapon is held at its grip, and the weapon meshes reach this far from the grip (the farthest
  vertex, 160 meshes; 18 more did not parse):

| weapon class | records | reach from the grip p50 | p90 | max |
|---|---|---|---|---|
| short blade | 114 | 27.5 | 46.5 | 60.0 |
| long blade, one hand | 63 | 59.8 | 64.9 | 65.9 |
| long blade, two hands | 45 | 87.5 | 92.4 | 93.0 |
| spear (from the middle grip) | 54 | 54.5 | 69.8 | 69.8 |
| blunt, two hands | 69 | 42-53 | 49-71 | 70.6 |
| axes, one-handed blunt | 105 | 33-38 | 34-42 | 43.9 |
| bow, crossbow | 9 | 36-46 | 36-47 | 46.7 |

So with any long blade, claymore, spear or staff drawn, the end of the weapon is past the 29-unit wall distance in
the ready pose: walk into a wall, a door frame, a pillar or a crate, and the blade is cut off where it meets the
surface. With the hands themselves an estimated 20-40 units ahead of the eye (not measured: that needs the first-person
idle pose from the `.kf`; the frame in step 5 settles it), the fists and the spell-casting hands also sink
into a wall the player hugs, and thin things in front of the player (a banner, a cobweb, a table edge, an NPC who
stands close) cross the arms. On desktop OpenMW and in the original, the arms stay on top.

The same bin is drawn after the transparent bin, so smoke, flames and spell particles between the eye and the hands
(5-40 units) are painted over by the hands, as on desktop. That one is accepted upstream and stays.

**FP2. No player body in shadow or water in first person.** `[Shadows] player shadows = true` on every web tier
(`index.html`), but the player has one `NpcAnimation`, rebuilt for the view mode. In first person its root carries
`Mask_FirstPerson`, which is in neither the shadow cast mask (`renderingmanager.cpp` 220-232: `Mask_Scene`,
`Mask_Actor`, `Mask_Player`) nor the water reflection mask (`water.cpp` 375). So in first person, by day, every NPC
casts a shadow and the player casts none; and looking down into still water at the shore shows no one standing there.
Upstream has the same behaviour (no first-person body anywhere).

**FP3. The first-person field of view is safe only while it equals the world's.** `OverrideFieldOfViewCallback`
folds the changed projection into the modelview matrix, so with `first person field of view` different from `field
of view` the arms' view-space positions, and with them their lights, fog and shadow lookups, are computed in a
distorted space. Both are 60 on the web, so the callback returns early. Recorded so that an Options slider for the
first-person FOV is not added without fixing this first.

## Why this matters for the realism track

It is the one object always on screen in first person. Every realism item that lands on the world (shadows, AO,
HDR, the AA pass) makes the world more solid, and a blade that disappears into a "solid" wall reads worse, not
better. FP1 costs nothing on any tier. FP2 is the one feature modern first-person games add for presence (your own
shadow at your feet at noon), and it is the high tier's to buy.

## How-to

### FP1: the viewmodel's depth moved into the first 1% of the depth range (every tier, both renderers)

The idea is Quake's viewmodel trick (`glDepthRange` 0 to 0.3 for the view model): no clear and no second depth
buffer; the arms are drawn in a depth slice in front of anything the world can reach. With the near plane at 1 unit,
the world reaches window depth 0.01 only at about 1.01 units (`1 - near/d`), which the near clip already cuts, so the
slice [0, 0.01] (standard Z) or [0.99, 1] (reverse-Z) is free.

Files: `openmw/files/shaders/compatibility/objects.vert` and its copy `fsroot/resources/shaders/compatibility/
objects.vert`; `openmw/apps/openmw/mwrender/npcanimation.cpp` (`setRenderBin`, the `__EMSCRIPTEN__` branch of
`DepthClearCallback`); the WebGPU objects shader in the WG corpus (`wasm-build/webgpu`).

1. **A uniform, not a depth attribute.** A per-part `osg::Depth` in the NIF states (`NiZBufferProperty`) would
   override a range set on the root, and the WebGPU bridge reads depth state per drawable (`viewportDepthRange`), not
   the callback's `applyAttribute`. So:
   - `objects.vert`, at the end of `main()` (after every use of `gl_Position`):
     `gl_Position.z = viewmodelZ.x * gl_Position.z + viewmodelZ.y * gl_Position.w;`
     with `uniform vec2 viewmodelZ;`.
   - The scene root's state set carries `viewmodelZ = (1, 0)` (no change). `NpcAnimation::setRenderBin`, for
     `VM_FirstPerson`, sets on `mObjectRoot`'s state set `(0.01, -0.99)` with a standard depth buffer (NDC -1..1,
     near at -1) or `(0.01, 0.99)` with reverse-Z (clip control 0..1, near at 1), from
     `SceneUtil::AutoDepth::isReversed()` (OT3-922 says the browser runs reverse-Z where `EXT_clip_control` exists,
     so both cases are live).
   - Only `objects.vert` needs it: the first-person parts are drawn by the objects shader (actors share it). The
     shadow pass never draws `Mask_FirstPerson`.
2. **Keep the web branch of `DepthClearCallback` as it is** (depth writes on, no clear). The arms now win every depth
   test against the world, and among themselves keep their order: arms at 5-100 units span about 32,000 steps of a
   24-bit buffer (0.002 units at 20 units), and a 32-bit float reverse-Z buffer has more.
3. **What post-processing sees.** The arms' depth now reads as about 1 unit away. Fog, AA and bloom don't care; an
   AO pass (OT3-1133) gets a large depth step around the arms and must not darken the world behind them: its range
   check (samples farther than the radius are ignored) handles it; check it on the AO frames. The distortion path
   (`objects.frag` 148) compares `gl_FragCoord.z` with the opaque depth and is not used on first-person parts.
4. **Desktop.** Leave the desktop branch alone (`#ifdef`), or use the uniform there as well and drop the FBO swap
   (simpler, one less render target). That is upstream's choice, not ours; the web needs only the first.
5. **Test.** A first-person still at a wall, before and after:
   - `_fixedpose.mjs` `setupCamera`, then `equip:iron claymore:1` and `stance:weapon` (as `_hitfeel.mjs` does), then
     `snapto:` a point 20 units from a Balmora house wall and `face:` the wall, so physics stops the player at 29.
     Three frames: claymore, iron longsword, bare hands with `stance:spell`.
   - Pass: the blade is whole on screen (its pixels on the wall side of the cut are there, not wall texture); the
     same pose 200 units back looks the same before and after within the AA noise (SSIM 0.98 or more); no
     z-fighting within the arms (gauntlet over hand).
   - Both renderers (the WebGPU objects shader carries the same line, WG corpus variant); s992's eight still views
     unchanged (nothing in hand there).
6. **Rollback switch.** `?vmdepth=0` sets the uniform to (1, 0) for an A/B.

**Cost per tier (FP1):**

| tier | GPU | CPU | memory, download |
|---|---|---|---|
| low | one multiply-add per vertex on the first-person meshes (a few thousand vertices) | one uniform on one state set | none |
| mid | same | same | none |
| high | same | same | none |

Needs an engine rebake (shader and C++), no peer change. Licence: our own code; the idea is decades old (Quake,
GPL-2.0, only the idea is used).

### FP2: a shadow-only body in first person (high tier, P3)

1. Give the player a second `NpcAnimation` in `VM_Normal` while in first person (`RenderingManager::renderPlayer`
   keeps one today), attached under `mPlayerNode` with a new mask `Mask_PlayerShadowProxy`, in the outdoor and indoor
   shadow cast masks and in the water reflection mask, never in the main camera's cull mask. Hide its head and
   helmet (`setHeadVisible(false)`-style, as the first-person arms already lack a head), so the shadow at noon has
   no head bobbing in front of the camera's own position.
2. Drive it from the same `CharacterController` state: the simplest form copies the base animation group and
   time each frame from the real animation (`Animation::getInfo` / `play` mirrored for the movement and idle
   groups only; attacks are seen through the shadow as a walking body, accepted).
3. `[Shadows] web first person body = true` on high only; `?fpbody=0`.
4. Test: s1280 `balmora-noon` and a shore pose, first person, looking down: one player shadow under the camera,
   moving with the walk; no body in the main view at any pitch; third person unchanged.

**Cost (FP2):** high only: one more skinned NPC in the shadow pass (about 10-15 draws for the body parts, skinning
on the CPU as every NPC's) and in the reflection pass when reflections are on; about 0.1-0.3 ms CPU on a mid-range
laptop. Low and mid: none (off).

### FP3: the first-person field of view (only with an Options slider)

If a first-person FOV slider is ever added: apply the arms' FOV in the vertex shader through a second projection
uniform (the arms' `modelToClip` with their own projection), keeping `gl_ModelViewMatrix` the true view-space
transform, instead of folding a projection change into the modelview. Cost: nothing measurable. Until then, keep the
two FOVs equal (`index.html` writes neither, so both are 60).
