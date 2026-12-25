# 1772: The first draws after a change of the picture's chain or size are refused on WebGL2

- **Where:** `openmw/apps/openmw/mwrender/postprocessor.cpp` (`createObjectsForFrame`, now `makeTargets`); OSG's
  `FrameBufferAttachment::createRequiredTexturesAndApplyGenerateMipMap` (FrameBufferObject.cpp:432) and `Texture::compileGLObjects`.
- **What:** `GL_INVALID_OPERATION: glDrawElements: Feedback loop formed between Framebuffer and active Texture.` in the harness logs of
  s1010 (post-processing, its WebGL2 client): 56 times on b7c67860 (30 November) and 56 times in each of two tries on bada13b8 (4 December); 35 times
  in s1012 on b7c67860. Nobody had read them.
- **The number explains itself:** s1010 gives 7 chain commands at each of two places. 7 x 5 draws inland and 7 x 3 in the street are 56, and
  the bursts in the log fall as the commands do (25 and 10, then 15 and 6: five commands, then two). So it is one frame for each change, not a lasting fault.
- **Why:** a change of the chain, the window's size or the resolution throws the scene's targets away. The next `FrameBufferObject::apply` makes the
  textures itself, on whatever texture unit is active, and does not tell `osg::State`. State believes that the unit still holds the texture it bound
  there, and does not bind it again for the first draws that want it. Those sample the target they are drawing into. WebGL2 refuses such a draw;
  desktop GL draws something undefined, so nobody upstream sees it.
- **Who:** WebGL2 players, when they change the resolution, the window's size or a post-processing effect: a few objects are missing for one frame. The live
  build 8093645c has it. WebGPU's picture does not come from this context. **Severity:** low for a player; for us it turns a harness run red since finding 1771.
- **Fix (OT3-2946):** before the scene's framebuffer is bound, `PostProcessor::makeTargets` makes this frame's missing targets through
  `State::applyTextureAttribute`, so State knows what it bound. In every other frame it asks four textures whether they exist.
- **On WebGPU it does nothing:** the main camera's callbacks run there too, since OSG still draws on a hidden WebGL2 context. The first line of
  `makeTargets` asks the bridge (`WebGpu::ownsPicture`) and returns while the device comes up, while it runs and after it is lost.
  `scenetargets1772.test.ts` reads that guard, and that nothing else in the engine takes the camera's pre-draw callback. In OSG only
  `QueryGeometry` (the sun's glare) would replace it, and it returns before that on the web, where OSG finds no occlusion queries.
- **Proof:** a small native program with OSG's own `State`, `Texture2D` and `FrameBufferObject` on a real GLES 3.2 context (Mesa), in the engine's
  order. Without the fix the next draw is given the target it draws into, on each of three texture units; with it, the texture it wants. The program is
  not kept. Compiled in all modes, **not yet run in the game**: s1010 on the next engine is the proof, and finding 1771's rule makes it fail if a draw is refused.
- **Engine rebuild.**

## Every graphics error in the harness logs since 1 December (read on the 23rd)

The logs print a browser's messages only after a FAIL, so a passed scenario of that time proves nothing either way.

| message | scenario, build | state |
|---|---|---|
| Feedback loop, glDrawElements | s1010 WebGL2, bada13b8, two tries | this finding: mended, not yet run |
| Mismatch between texture format and sampler type, 256 times, then "too many errors" | s1546 and s1581, 8093645c; s2205 in rain, 60271e3a | mended in f7309b6bc (finding 1678, OT3-2909), which 60271e3a does not have |
| WebGPU: `omw-gpu-time-read` used in submit while mapped | many, up to fa9f1157 | mended in a1d32e3ea (OT3-2457), which 1152f3dc and 60271e3a have; on the known list |
