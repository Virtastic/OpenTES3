# 715. WebGPU built every opaque shadow caster from nothing in every frame

- **Where:** `openmw/components/sceneutil/mwshadowtechnique.cpp` (`_shadowCastingStateSet`), `shadowsbin.cpp`,
  `openmw/files/shaders/compatibility/shadowcasting.vert` and `.frag`.
- **Who is affected:** everyone on WebGPU with shadows on, most on mid and high, where buildings and trees
  cast over two maps; little on low (one map over 512 units, no object shadows). Only frame time.
- **Severity:** medium.
- **Ticket:** OT3-2246.

## Cause

WebGPU keeps the draw of something that did not change (OT3-1029), but only if the draw's own state gives
every value its shader reads. A value left over from an earlier draw depends on the order of the draws, so
the record is refused, silently.

`ShadowsBin` moves the opaque casters out of their own state into one shared by all of them, to change
state less often. That state gave the casting shader no `diffuseMap`, `alphaRef`, `colorMode` or
`osg_FrontMaterial_*`. An opaque caster does not use them, but the shader declares them.

## Fix

The state above all casters gives them defaults: GL's own material, texture unit 0, no alpha test. An
object's own values are further down and still win, so transparent casters are drawn as before.

## Proof

`server/test/shadowcasteruniforms.test.ts` reads the names from the two shaders and failed before the fix
with those eight. That such a draw is refused was read in `wgpu_scene.cpp` (`recordKeptTextures`) and
`osg_wgpu_bridge.cpp` (`completeKeep`), not measured; nor is the gain.

Needs an engine rebake.
