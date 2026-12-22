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
