# WebGPU held against WebGL2: by reading, and by the window pictures (pass 344)

2026-12-23. Code: tip `46ba4f8fb`. Reason: the player's figure was missing from the inventory window on WebGPU (OT3-3074). Pictures had shown it since 30 November and nobody saw it, because most WebGPU scenarios compare WebGPU with itself.

**In short:** I looked for more faults of that kind and found **no second one that a player can see**. Not proven for the windows of which no pair exists (second table): the race window at character creation comes first.

**The kind of fault:** the engine sets something for OpenGL, and the WebGPU bridge does not take it over. A missing uniform or texture is counted and logged. **A missing state is silent.** Nothing in a log would have named OT3-3074.

How sure: **seen** = I looked at a picture of both renderers; **read** = from the code only; **computed**.

## What the engine tells OpenGL, and what the bridge takes over

Bridge: `wasm-build/webgpu/osg/osg_wgpu_bridge.cpp` (`targetFor`, `glStateOf`, `samplerOf`, `textureSource`), `wgpu_scene.cpp` (`beginPass`), `scene_logic.cpp` (`samplerFor`).

### Not taken over

| state | where the game uses it | what a player sees wrong | how sure |
|---|---|---|---|
| **Viewport in a camera's state set** | only the inventory figure (`characterpreview.cpp`, `setViewport`) | **no figure in the inventory window**, OT3-3074. Mended in `c6f2452cb`, not in this branch, no picture yet. The mend puts it at the right end of the texture (`beginPass` does not turn the rows of a texture pass) | fault seen, mend read |
| Stencil | `nifloader.cpp` (NiStencilProperty) | nothing: none of the 7,481 retail meshes uses it. A mod's mesh could | read |
| Number of samples of a render texture | the inventory and race figures | edges of the figure less smooth than on WebGL2 at the same size; OT3-1519 draws it larger instead | read |
| Copy of the screen into a texture (`copyTexImage2D`) | background of the engine's loading screen (`loadingscreen.cpp`) | nothing today. It would be black, but no frame drawn within a load is shown in a browser, and the wait for pipelines (OT3-1792) happens at the first load, behind the page's own loading screen | read |
| Border colour, LOD bias, LOD limits | border: rain occlusion, ripples | nothing: WebGL2 has no border either, both clamp to the edge. The other two are not used | read |
| Line width, wireframe, second colour mask, second blend switch, depth clamp, alpha test as a state, clip planes as a state | debug views, normals target, water | nothing: WebGL2 does not have them, or the normals target is off on the web, or a shader does the work on both | read |
| Constant blend colour | nowhere | nothing | read |
| Average brightness for effects (`omw_GetEyeAdaptation`) | no shipped effect asks for it | nothing. An effect of a player's own that asks for it would be wrong | read |
| The `debug` effect (depth view) | developers | **does nothing on WebGPU** (build of 30 November) | seen |
| Clearing only a camera's viewport | WebGPU clears the whole texture | nothing: the world map's cell cameras clear nothing, the figure's camera wants all of it cleared | read |

### Taken over, and checked against what OpenGL gets

| state | note | how sure |
|---|---|---|
| Blend function and equation, depth test, write and range, culling, front face, colour mask, polygon offset, alpha to coverage | a value changed in place is noticed too (`attributeContent`) | read; decals, water and mirrored parts seen |
| Viewport of a camera, viewport of each effect pass, depth range of the sun | | read |
| Texture wrap, filters, anisotropy | a filter changed in the options is read again (OT3-2095) | read |
| Texture matrices (moving clouds, lava, ground) | uniforms, the same shader source on both | read; clouds seen |
| Texture formats, alpha of formats without alpha | OT3-959 | read; icons seen |
| Movies | each picture is a new image, so it is uploaded. If two pictures came between two draws the old one could stay one draw longer | read |
| Particles | line by line against OSG: same axes, size, colour, order. Points and lines are not drawn, and that is logged | read; fire, smoke and candles seen |
| Water clip planes | the dotted line along the shore in the pictures of 30 November is OT3-1014, mended; gone in s2145 and s2205 of 22 December | seen |
| Screenshot key and the picture of a save | answered from a copy of the canvas up to about 2 s old (`docs/WEBGPU.md`) | read |
| Own arms in front of walls | the arms lie in the front 1% of the depth on both (OT3-1185) | read |

## Small pictures inside windows

Pairs: s1011 of `b7c67860` (30 November, both rounds), s2003 of `60271e3a`, s1481 of `1152f3dc`. The pairs of s1011 are three weeks old: they show what the bridge could do then.

| window or picture | result | pair |
|---|---|---|
| Player's figure in the inventory | **missing on WebGPU** | s1011, seen |
| Item icons, spell window, stats, effect icons, bars, hand icon | equal | s1011, seen |
| Small map, local map with fog, world map | equal | s1011, s2003, seen |
| Journal (one page), dialogue, spellmaking, main menu | equal | s1011, seen |
| **Race window at character creation** | **no pair.** By the code it should be right: its camera has its own viewport (512x512) | s1011 takes it, see below |
| Class and birth sign with their pictures | no pair | s1011 takes them |
| Book, scroll | no pair. The journal uses the same kind of page | a step in s1011; needs a way to open a book |
| Barter, companion, a container | no pair. **They open the same inventory window beside them** (`windowmanagerimp.cpp` 404, 516, 750), so the figure is missing there too until OT3-3074 is built (read) | a step in s1011 (`svc:open:Companion` exists, s1337) |
| Enchanting, alchemy | no pair; same parts as spellmaking | a step in s1011 (`svc:open:`, as for spellmaking) |
| Tooltips | no pair | s1011: rest the mouse on an item in the inventory step |
| Save list with its picture | no pair | s300 or s68, one picture each renderer |
| Loading screen | none needed: the engine's is not shown in a browser | |
| Movies | no pair | s2134, one picture during the movie |
| Red flash when hit | seen on WebGL2 only (s1481); no WebGPU picture taken within a hit | s1481, by chance |

World pairs looked at as well (sky, water, shadows, effects, fire, smoke, three towns: s1000, s1001, s1002, s1010, s1013, s989 of 30 November; 16 of the 35 pairs of s1481): no new fault. Known ones in them: no world outdoors on WebGL2 in weather without sun (OT3-2909), the pink wood by a torch on WebGPU (OT3-2898).

## What would catch the next one

1. **Run s1011 on the noon build.** It has not run since 30 November. Its character creation steps failed then on both renderers because the test's own automatic creation closed the windows; that was mended (`e12785bff`) and never run. One run shows the figure, the race window, class and birth sign on both renderers. The two tours took about 7 minutes then, without the boots.
2. **s1011 would pass with the figure missing.** Its inventory pair had 0.75% of the picture different and similarity 0.97; allowed are 10% and 0.80. It should also compare the figure's box alone, as it does for the dialogue window (`pairBox`). Not built.
3. **One log line for each state the bridge meets and does not take over** (an idea, not built): stencil, a sampler's border, a state set's viewport, once for each kind. It would have named OT3-3074 on the first day.
