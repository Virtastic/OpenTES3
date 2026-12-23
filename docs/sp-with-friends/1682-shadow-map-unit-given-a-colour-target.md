# 1682: The first frames of ambient occlusion and contact shadows are refused on WebGL2

- **Where:** `openmw/apps/openmw/mwrender/pingpongcanvas.cpp` and `luminancecalculator.cpp`; OSG's `FrameBufferAttachment::createRequiredTexturesAndApplyGenerateMipMap`.
- **What:** `GL_INVALID_OPERATION: glDrawArrays: Mismatch between texture format and sampler type (signed/unsigned/float/shadow)`, four times for each page load.
  Build 65b8c54f, 23 December: s80 and s98 (WebGPU) and the first visit on WebGL2; build 60271e3a: the WebGPU run of e5 and s2205's client on high. s2205's client on low has none.
- **Which four:** the two passes that read the sun's shadow maps, `ao` of `ssao.omwfx` and `march` of `contact.omwfx`, once in each of the two canvases that take turns.
  No other pass has a shadow sampler, and low has neither effect.
- **Why:** the canvas makes its targets with `FrameBufferObject::apply`, which makes a texture on whatever texture unit is active and does not tell `osg::State`
  (the mechanism of finding 1772). The canvas is drawn right after the HUD camera's state, whose last unit is the sun's second shadow map. State believes that the map is still there; the passes are given a colour target.
- **Since when:** 2b6d0d6ff (OT3-2420, 22 December) brought the shadow maps into these effects. The live build 8093645c does not have the fault.
- **Who:** WebGL2 players on mid and high: at the start, and for two frames after a change of the window's size, the resolution or the chain of effects. The two effects' targets then
  hold their clear colour, which is their darkest value, so a short dark flicker is likely (read, not seen). WebGPU players see nothing: there it is the hidden WebGL2 context, before the device is ready.
  **Severity:** low for a player; it turns every WebGL2 run on mid and high red since finding 1771.
- **Fix (OT3-3276):** before it makes a target, the canvas makes unit 0 active and tells State that it does not know what is bound there, so State binds it anew.
  Only in the frames that make something. Once WebGPU draws the picture, this function is not called.
- **Proof:** a small native program: the real `pingpongcanvas.cpp` and `luminancecalculator.cpp` with OSG's own sources on a GLES 3.2 context (Mesa, software), the two effects as
  bare stand-ins with the same samplers and targets, and WebGL2's rule for samplers checked before each draw. Without the fix 4 draws are refused after a start, 4 after a new size and
  4 after a new chain (with eye adaptation 6, 6 and 4), all on the second shadow map's unit; with it none of 486, and every sampler reads the texture State believes in.
  The program is not kept. `canvastargets1682.test.ts` reads the source. Syntax gate ok in all modes. **Not yet run in the game:** any WebGL2 scenario on mid or high on the next engine shows it.
- **Not covered (OT3-3289):** one effect switched on or off, or one given up for lack of memory. Then `PostProcessor::dirtyTechniques(false)` drops every effect's
  target without handing the canvas its list, and a pass makes its target itself, on the active unit. In the program that was the distortion's unit, not a shadow map's:
  the shadow maps stay right, but for one frame a pass that reads the distortion gets a wrong picture. Only `internal_distortion.omwfx` reads it; it draws into no target of its own, so no refused draw is expected.
- **Engine rebuild.**

## Other places that make targets the same way (read only, not mended; OT3-3289)

| place | when |
|---|---|
| OSG's `RenderStage::runCameraSetUp`: every camera that draws into a texture (local map, water's reflection and refraction, inventory figure, sky, shadow maps, rain's occlusion) | once for each new camera |
| `ripples.cpp`: the two ripple textures | first ripples |
| `compositemaprenderer.cpp`: distant land's composite maps | each new map |
| `postprocessor.cpp`: `Tex_Normal`, which `makeTargets` leaves out | when an effect asks for normals |

Any of them can leave the wrong texture on one unit until State changes that unit. The logs named above show no refused draw from them; a wrong texture of the right kind would give no message.
