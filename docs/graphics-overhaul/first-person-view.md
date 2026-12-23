# First-person view on WebGL2 and WebGPU: hands, weapon, depth, FOV, shadows

Area: camera and actors. Priority: **P1** for FV1 (a stranded fix for a defect every melee player sees), P3 for the
rest. Read 2026-12-04 (pass 203) from OpenTES3 `6f22ee09e`: `openmw/apps/openmw/mwrender/npcanimation.cpp` 320-446
(`DepthClearCallback`, `OverrideFieldOfViewCallback`, `setRenderBin`) and 555-566, `postprocessor.cpp` 690-745
(`FBO_FirstPerson`), `renderingmanager.cpp` 184-232 and 1251-1262, `files/settings-default.cfg` (`near clip = 1`,
`field of view = 60`, `first person field of view = 60`, `reverse z = true`), `wasm-build/webgpu/scene_logic.cpp`
2242-2253 (`viewportDepthRange`), `wgpu_scene.cpp` 4015-4017 and 5177-5203. Builds on the archived note
`archive/first-person-viewmodel-walls-shadow.md` (pass 25: FP1-FP3, the weapon reach table). Nothing run.

## What the two renderers do today

| item | WebGL2 | WebGPU bridge |
|---|---|---|
| first-person bin (`RenderBin_FirstPerson`, "DepthClear") | drawn after transparents with depth writes on, **no depth clear** (`__EMSCRIPTEN__` early return: the FBO swap raised `GL_INVALID_OPERATION`) | same draws, captured from the same GL stream; the early return means no `glClear` ever reaches the bridge, so there is no mid-pass depth clear to translate. One depth attachment per scene pass (`depthLoadOp` Clear/Load per pass, 4015) |
| depth convention | reverse-Z where clip control exists (OT3-922) | the engine's per draw (OT3-922, `passConv.reversedZ`); `glDepthRange` becomes the viewport min/max depth (`viewportDepthRange`); an inverted range cannot be expressed |
| near plane | 1 unit, shared with the world | same projection |
| FOV | 60/60: `OverrideFieldOfViewCallback` returns early | same (CPU cull, no renderer difference) |
| shadows on the hands | received (objects shader), not cast (`Mask_FirstPerson` not in the cast mask) | same, via the WG shadow pass |

So the two renderers behave **identically** for the first-person view: both inherit the same missing isolation.
There is no WebGPU-specific defect in this path today; the difference only appears once a fix lands (FV2).

## Defects

**FV1 (P1, OT3-1662). The FP1 fix is not on OpenTES3.** OT3-1185 (the viewmodel moved into the front 1% of the
depth range by a `viewmodelDepth` uniform at the end of `objects.vert`) was implemented twice (`3196e860d` on
`ot3-fan-gfximpl2`, `fe7cd01d8` on `ot3-int-gfx`, 2026-12-02) and the ticket says Awaiting Bake/Sweep, but neither
commit is an ancestor of `OpenTES3`, there is no `viewmodelDepth` in either shader tree, and it is not in
`APPROVE-PATCHES.md`. Players on both renderers still see a longsword, claymore or spear cut off by any wall the
29-unit collision box lets them reach. The fix is cheap and already written: cherry-pick `fe7cd01d8`, rerun
`viewmodel-depth.test.ts`, regenerate `wgsl/out`, rebake, prove with s990's OT3-1185 views on both renderers.

**FV2 (P3, note only). Once FV1 lands, check the post effects that read depth.** The arms' depth reads as about 1
unit away. Soft particles on WebGPU (OT3-1013's opaque depth copy) and any AO pass then see the hands as an occluder
at the near plane: a spell-hand particle effect (casting VFX) drawn in front of the hands with soft particles on could
fade to nothing where it overlaps them. Expected harmless (those particles are drawn before the first-person bin, so
the copy does not contain the arms yet on WebGPU; on WebGL2 the same order holds), but the s990 frames should include
the spell stance with a cast, on both renderers.

**FV3 (P3, already FP3).** A first-person FOV slider must not be exposed while `OverrideFieldOfViewCallback` folds the
projection into the modelview (lights, fog and shadow lookups on the arms are computed in distorted space). Both
FOVs are 60 and `index.html` writes neither. Unchanged; OT3-1212.

**FV4 (P3, already FP2).** No player shadow or reflection in first person (`Mask_FirstPerson` is not in the shadow or
water masks). Same as upstream; OT3-1211.

## Cheap improvements

1. FV1: land `fe7cd01d8` (zero frame cost: one multiply-add per first-person vertex). Biggest visible win here.
2. Do **not** chase the WebGL2-legal FBO swap (`FBO_FirstPerson` + clear + depth re-accumulation). On WebGPU it would
   mean ending the scene pass and starting a second one with a cleared depth plus a re-draw into the opaque depth: two
   extra passes per frame and an MSAA resolve split, for nothing the depth slice does not already give.
3. Keep `near clip = 1`. Raising it (a common "fix" for clipping) costs the hands their fingertips at 5-20 units and
   gains nothing once FV1 is in.

Needs an engine rebake (FV1 only). No peer change, no assets, no licence concern.

## Against the original, 2026-12-23 (OT3-2942)

FV1 above has landed since (`viewmodelDepth`, live since hotfix 13). This pass drew the first-person arms on the host from the retail meshes and first-person animations with the shaders' sums: Wood Elf, Nord, High Elf and Redguard, by day, at night, in a shop and in a tomb, low and high. WebGL2 and WebGPU have the same source. **Computed or read, nothing seen in the game.**

| what | verdict | how it was found |
|---|---|---|
| Dark rim along the arms and the weapon on every wall, table or person within 72 units (mid, high) | **a fault, mended (OT3-2942)** | up to 16% darker, moving with the arms: ambient occlusion took the arms for a plate right before the eye. The shipped shader drawn by `ssao.test.ts`: 0.84 before, 1.00 after |
| Torch in the hand indoors: hand, blade and torch burnt out | **a fault, known; mended by `?peoplecap=1`** (off) | Wood Elf, share of all that is held burnt out: original 0%, high 26%, low 19%; with the switch 9% (nearly all of it the torch's own head) and 1%. The switch covers the first-person arms too, near any lamp indoors. Outdoors the same limit is always on: at night 7% on high, 0% on low |
| Light on the hands without a torch | in order | in the shop 1.3 to 1.5 times the original, as the room is. By day a fist turned to the sun is up to 1.6 times as bright, 5 to 30% over full light, as faces are |
| Cut off by the near plane | in order | all ten first-person weapon, spell and torch animations sampled 15 times a second: nothing in view comes nearer than 3.4 units (the sleeve in a spear thrust); the plane is at 1 |
| Shadows | in order | the arms take the shadow of roofs and trees and cast none, not even on each other. The sun's contact shadows cannot fall on them. The player has no shadow of their own in first person (FV4) |
| Seams at wrist and sleeve | as in the original | the hand's edge shows as a fine ridge at a bare wrist, in the original's meshes too; light does not jump across it |
| Sharpness so close | as in the original | hands are 64 x 64 texels, 2 to 7 screen pixels to a texel at 1080p; blades 3 to 7; the back of a raised shield 14. Only new textures would change that |
| Glow of an enchanted weapon | in order, read only | added after the light since OT3-1170, so it shows in the dark as in the original |
| Field of view | in order | 60 degrees upright, for the world and the arms alike: 75 across at 4:3. To my knowledge that is the original's; not looked up |
| In the water | in order, read only | the arms take the water's fog by their true distance. A hand below the surface with the eye above it is drawn over the water, untinted, as in desktop OpenMW |
| A flame or a spell's glow in the hand | **small, for later** | everything in the hands is drawn in one unsorted pass, the left hand first: a blade that swings behind the torch's flame can be painted over it for a moment. Read only; desktop OpenMW does the same. To mend: draw what is blended last in `DepthClearCallback`'s bin |
