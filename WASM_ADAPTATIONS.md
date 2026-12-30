# WASM Adaptations

How a desktop C++ game engine was made to run inside a browser tab.

OpenMW is a native, multi-threaded, OpenGL application built around the assumption that it owns
the machine: it blocks on a main loop, spawns threads freely, talks to a desktop GL driver, and
reads files off a real disk. A browser grants none of that. This document catalogues every place
the engine had to diverge for the WebAssembly/WebGL2 target, and — more importantly — *why*. Every
divergence is guarded by `#ifdef __EMSCRIPTEN__` (C++) or `#if @useGLES` (GLSL); the desktop code
path is left byte-for-byte intact.

Target: **desktop Chrome / Chromium** (WebGL2 via ANGLE, SharedArrayBuffer, cross-origin isolation).

---

## 1. Rendering — desktop GL → WebGL2 / GLES 3.0

WebGL2 is GLES 3.0. OpenMW's renderer (OpenSceneGraph) and its "compatibility" shaders assume
desktop OpenGL with a fixed-function pipeline. Bridging that gap was the largest single effort.

### The GLES shader port
OpenMW's shaders are GLSL 1.20 with fixed-function built-ins (`gl_Vertex`, `gl_ModelViewMatrix`,
`gl_FrontMaterial`, `gl_Fog`, `gl_TextureMatrix`, `gl_ClipVertex`, `gl_FragData`). None of those
exist in GLES 3.0. `components/shader/shadermanager.cpp` gained an `adjustSourceForGLES` transform
that rewrites each shader to `#version 300 es`: fixed-function attributes/uniforms become generic
(`osg_Vertex`, `osg_ModelViewProjectionMatrix`, …) using OSG's attribute aliasing
(`setUseVertexAttributeAliasing`/`setUseModelViewAndProjectionUniforms`, enabled in
`apps/openmw/engine.cpp`), `texture2D`→`texture`, `varying`→`in`/`out`, `gl_FragData[n]`→declared
`layout(location=n) out`, and precision qualifiers injected.
`gl_TextureMatrix[n]` becomes identity, except for the units a permutation lists in its
`textureMatrixUniforms` define, which read a flat `uniform mat4 osg_TextureMatrixN` the call site
keeps equal to the unit's `osg::TexMat` (GLES has no texture matrix; OT3-923): the terrain's layer
tiling and blendmap offset (`components/terrain/material.cpp`) and the sky's cloud scrolling.
Objects (OT3-924): `ShaderVisitor` lists the units of a drawable's textures that carry an
`osg::TexMat` (NIF `UVController` animation, NiTexturingProperty/BS UV transforms) and adds a static
`osg_TextureMatrixN` beside any TexMat that has none; `UVController` adds and animates its own, and
the NIF loader gives UV-animated nodes an identity TexMat at load so the visitor sees the unit.
The rewrites are plain scans (`components/shader/glesrewrite.hpp`), not `std::regex`: about 40
regex constructions and passes per merged source cost ~11 ms each time a shader variant was first
needed (a 213 ms frame for the rain's); the scans give the same bytes in ~0.07 ms. On the web the
`$link` statements are parsed the same way.

### One shader per stage (the merge)
WebGL permits exactly **one** vertex and one fragment shader object per program, but OpenMW composes
each stage from several `$link`ed sub-shaders (e.g. `objects.vert` + `lighting_vertex.glsl`). On the
web these are inlined into a single translation unit before compilation, then a GLSL-aware dedup
pass removes duplicate top-level declarations pulled in through shared includes.

### Fixed-function material, fog and lighting → flat uniforms
There is no fixed-function state to read on GLES, and — critically — **struct-member uniforms
(`osg_FrontMaterial.diffuse`) silently read as zero on ANGLE**. Material and fog state are therefore
flattened to plain uniforms (`osg_FrontMaterial_diffuse`, `osg_Fog_color`, …) and fed every frame:
material from `components/shader/shadervisitor.cpp`, fog from `components/sceneutil/stateupdater.cpp`,
and animated material controllers from `components/nifosg/controller.cpp`. Without this the sky,
smoke, and unlit geometry rendered black.

### Actor skinning (CPU) and vertex morphing
Actors are skinned on the CPU (`components/sceneutil/riggeometry.cpp`), which rewrites every vertex
each frame into a dedicated per-array VBO. This works correctly on WebGL2 and holds 60fps. (An
optional GPU vertex-shader skinning path was prototyped but **reverted** — it reshuffled the
post-processor/opaque-depth texture-unit reservation and regressed scene rendering; see the
"Revert GPU vertex-shader skinning" commit. `riggeometry.cpp` is back to the stock CPU path.)

Vertex **morphing** (`components/sceneutil/morphgeometry.cpp`, driven by a `NiGeomMorpherController`
— used by NPC/player heads for blink/talk facial animation) is **disabled** on the web
(`components/nifosg/nifloader.cpp`, `#ifdef __EMSCRIPTEN__`): the mesh renders as its static source
geometry instead of being wrapped in a `MorphGeometry`. `MorphGeometry` rewrites its vertex VBO every
frame across two double-buffered `osg::Geometry` copies, and under WebGL2/ANGLE with forced VAOs that
per-frame re-upload does not reach the GPU correctly — the head rendered as a collapsed cone even
though the CPU-side vertices were provably correct (unlike CPU skinning, `MorphGeometry` gives only
its position array a dedicated VBO). The morph targets are tiny eyelid/mouth deltas held at weight 0
most of the time, so the only visible cost is the loss of subtle facial blink/talk; the head shape is
correct.

### Water reflection/refraction clipping without clip planes
GLES has no `gl_ClipVertex` / user clip planes. The water reflection/refraction RTT cameras emulate
the clip plane with a world-space `clipPlane` uniform published from `apps/openmw/mwrender/water.cpp`
and a fragment `discard` in the scene shaders (`#if @useGLES`). The main camera pass must NOT clip —
but a GLSL uniform is not per-pass state: if the main pass left `clipPlane` unset it would keep the
stale value last written by a water RTT camera and discard all above-water geometry (only sky + water
+ the shoreline base draw). So a neutral `clipPlane = vec4(0)` is published on `mRootNode`
(`apps/openmw/mwrender/renderingmanager.cpp`, `#ifdef __EMSCRIPTEN__`): the main pass inherits it
(`dot()+w == 0` → nothing discarded) while the RTT cameras — descendants of `mRootNode` — override it
with their real per-frame plane, so reflection/refraction clipping still works.
The refraction's plane is the one desktop's `ClipCullNode` clips at (OT3-1014): its `FlipCallback`
writes the culling camera's `clipPlane` every cull (`webShaderClipPlane`), with the `clipFudge` that
moves the plane a few units above the water (2.5 u plus a share of the eye's height) and the flip
when the eye is under the water, carried into the frame the shaders compute `passClipDist` in (a
scene point times the RTT camera's own view matrix). The plane exactly at the water level lost the
geometry right at the waterline, and those refraction texels kept the RTT clear colour: a dotted
bright fringe once the water reads the shore depth. The reflection publishes its clip node's plane
the same way (OT3-1016): its camera's view matrix is the mirror scale(1,1,-1) * translate(0,0,2wl),
so the shaders see z' = 2wl - z, and the world-space plane (0,0,1,-wl) it used to publish kept the
geometry UNDER the water and dropped everything above it (hidden while `[Water] reflection detail`
is 0, the page default: the sky does not clip). Carried through the mirror, desktop's plane keeps
z >= wl - |clipFudge| (z <= wl + |clipFudge| with the eye under the water), as the ClipNode does.

### WebGL2-legal framebuffer & texture formats
WebGL2 is stricter than desktop GL about renderable formats. Several OSG defaults had to be made
sized/explicit:
- **Unsized `GL_RGB` is not color-renderable** → RTT color attachments use `GL_RGBA8`
  (`components/terrain/chunkmanager.cpp`, `components/sceneutil/color.cpp`).
- **Unsized depth is rejected** → depth/shadow buffers use `GL_DEPTH32F_STENCIL8` /
  `GL_DEPTH_COMPONENT32F` with explicit source format+type (`components/sceneutil/depth.cpp`,
  `components/sceneutil/mwshadowtechnique.cpp`).
- **`GL_BGRA` GUI textures** are not an accepted upload format → channels are swapped to RGB in
  `components/resource/imagemanager.cpp` (otherwise menus render black).
- **`glGenerateMipmap` on compressed (DXT/S3TC) textures raises `GL_INVALID_OPERATION`** → guarded on
  every path, including FBO attachments (`deps/src/osg/.../Texture.cpp`, `FrameBufferObject.cpp`).
  A compressed world texture that ships without stored mips (31 retail files, the Bloodmoon bear
  armour among them) is decoded to RGB(A)8 at load instead, so it gets a chain like any
  uncompressed image (OT3-1070: `components/resource/s3tcdecode.cpp`, called from
  `imagemanager.cpp`; `[General] build missing mipmaps`, the page's `?mipgen=`). GUI textures are
  left compressed.
- **No `GL_QUADS`** → water is emitted as triangles (`components/sceneutil/waterutil.cpp`).

### MyGUI without client-side arrays
GLES has no fixed-function vertex arrays or client-side vertex data. The MyGUI render backend
(`components/myguiplatform/myguirendermanager.cpp`) resolves OSG's attribute-alias locations at
runtime and feeds all GUI geometry through VBOs + `glVertexAttribPointer`.

### Stable shadows
The desktop shadow basis is derived from the view frustum and shimmers as the camera yaws. The web
build uses a fixed world-up basis with texel snapping (`components/sceneutil/mwshadowtechnique.cpp`)
— a small quality win that also sidesteps per-frame shadow instability. Since OT3-1048 mid and high
draw two cascades: the split is a fixed distance (the PSSM formula over `[0, maximum shadow map
distance]`, `webCascadeSplit`, not over the near/far of what is on screen), and
`shadows_fragment.glsl` blends the cascades over a band instead of switching in one pixel.

### A stable per-object light cut (OT3-1071, OT3-1049)
Upstream cut an object's point lights to `max lights` by radius over the squared distance to its
bound's centre; a terrain or object-paging chunk is one object and changes size as the player
walks, so the winners flipped (a lamp pool that comes and goes). The web cuts by the gap between
the light and the nearest point of the bound, ties by reach then id, holds last frame's lamps
against near-equal newcomers (`components/sceneutil/lightcut.hpp`, host-tested in
`wasm-build/lightcut-hosttest`), and keys the light-list StateSet cache by the culling camera's
view matrix as well as the ids, re-picking a node's list for a second view in the same frame
(`components/sceneutil/lightmanager.cpp`).

### The draw-up's light and shadow counters (OT3-1105, TEST builds only)
`window.__omwLightStats` (`lightmanager.cpp`: light lists picked, lit, cut at `max lights`, cut
lists whose lamps changed, the most candidates, the distinct light-list StateSets) and
`window.__omwShadowStats` (`mwshadowtechnique.cpp`: cascades and split, the shadow light's
direction and elevation, the base and cascade-0 map width and texel size, the fade, whether the
night light casts, set from `RenderingManager::setNight`) explain what the draw-up scenarios
(`wasm-build/drawup.mjs` FRAME_STATE) see. They compile only with `OMW_TEST_HOOKS`; the release
check (`deploy/lib/verify-images.sh`) refuses an `openmw.js` that names them.

### The actors' draws (OT3-1108)
Every actor's base node (NPCs and creatures in `mwrender/objects.cpp`, the player's in
`RenderingManager::setupPlayer`) carries a cull callback that reads the CullVisitor's render-leaf
number before and after the actor's subgraph: the difference is that actor's draws in the main
view, the shadow maps or another pass. `window.__omwActorDraws` (running totals, every 4th frame)
feeds the page's `[telemetry] actorDraws= actorShadowDraws= actorsDrawn=` and s990's OT3-1108 A/B.
Web builds; two integer reads per actor and pass. The TEST_HOOKS export `omw_debug_hide_actors`
(`engine.cpp`, page `?noactors=1`) clears `Mask_Actor | Mask_Player` from the main cull mask.

### Terrain layers four to a pass (OT3-1073)
Upstream draws a terrain chunk once per texture layer, each pass lit, fogged and blended by its
blendmap. The web binds up to four layers and their blendmaps in one pass
(`components/terrain/material.cpp` `createGroupedPasses`, `compatibility/terrain_layers.frag`),
sums them before lighting and writes the group's weight as alpha, so the same blend functions give
the same picture in ceil(layers / 4) passes. Layers with normal, specular or parallax maps (mods)
and composite maps keep the per-layer path. Normal maps of two channels, as the page generates them (OT3-1157), join a
group with `[Terrain] web ground one pass` (page `?groundpass=1`, off): the group's weights are then packed
in one RGBA texture and the maps take the blendmaps' units. `?terrainpasses=multi` (`OMW_TERRAIN_MULTIPASS=1`)
forces it for an A/B.

### First-person arms in front of the world (OT3-1185)
Desktop draws the first-person bin after clearing a proxy depth buffer (`DepthClearCallback`); the
web skips that FBO dance (GL errors under WebGL2), so the arms and weapon shared the world's depth
and a blade sank into any wall within its reach. `objects.vert` now moves `gl_Position.z` by the
`viewmodelDepth` uniform last in `main()`: the scene root (and the character preview) carry
(0, 0), no change; `NpcAnimation::setRenderBin` / `updateNpcBase` put (0.99, -0.99) (window depth
[0, 0.01]) or, under reverse-Z, (0.99, 0.99) ([0.99, 1]) on the first-person root, the front 1% of
the depth range that the world reaches only inside 1.01 x the near clip. Both renderers (the WGSL
is generated from the same source). `[Camera] web viewmodel depth` (page `?vmdepth=0`) turns it off.
Its third value is the next section's.

### The player's own shadow in first person (OT3-1211)
In first person upstream draws the arms alone, and arms cast no shadow, so by day everybody but the player had one. With
`[Shadows] web own shadow` (off; page `?ownshadow=1`) `mwrender/ownshadow.*` hangs the player's whole third-person body
below the player's node, in a group that lets only the shadow maps' camera through. It wears what the player wears and
plays what the arms play, but the movements the first-person skeleton lacks (crouching still, floating still, swimming:
`ownshadowsteps.hpp`), and touches nothing of the player: no sound, no light, no word to the scripts, no reset
(`NpcAnimation::VM_ShadowOnly`). It rests while no shadow map is drawn (night, rain, a room without shadows). The arms
hang where its head and chest are, so they look their shade up 80 units nearer to the light (`viewmodelShade` in
`objects.vert`): a roof still shades them, but a thing thinner than that and closer than that to the hand does not.

### The enchantment glow as an emission (OT3-1170)
`SceneUtil::addEnchantedGlow` put the glow on as `envMap`/`envMapColor`, the names the NIF loader
gives Bethesda's sphere-map shine. The web lights env maps (`apply lighting to environment maps`),
so the glow was multiplied by the room's light (invisible in a dark tomb), and on a shiny mesh
(Fireblade, the staves) it replaced the shine and took the NIF's white colour. The glow now has its
own slot, `glowMap`/`glowMapColor` (`shadervisitor.cpp` defaultTextures, `getDefaultDefines`),
sphere-mapped like the env map and added after lighting in `objects.frag`. `[Shaders] enchant glow
emissive` (page `?glowlit=1`) restores the old slot. WebGPU: `permutations.mjs` carries the glow
materials.

### The wake ripple map: sleep, and 512 on low (OT3-1174)
The ripple map (`mwrender/ripples.cpp`) ran its two full-map passes on every exterior frame, water in
view or not. After 4 s without a wake (`ripplestep.hpp`, new: the field is below 1% by then) both
passes stop; the next wake clears the map (`rippleReset` in `ripples_blobber.frag`; the compute
paths read off the map, which loads 0) and starts them again. `[Water] ripple map size` sizes the
map: 512 texels at 5 units a texel stepped at 30 Hz on the page's low tier (the same 2,560-unit area
and wave speed as 1024 at 2.5 and 60 Hz, an eighth of the work), read by the water shader's defines
and the WebGPU dispatch. `[Water] web ripple sleep` (page `?ripplesleep=0`) and `?ripplemap=` for an A/B.
OT3-1180: the simulation keeps the map's rate below it (`RippleStep::stepsFor`, up to two steps a
frame, each a blobber and a simulation; a step past the first blobs with a stampless, unshifted copy
state), on WebGL2 and WebGPU alike, so rings spread at 79 units/s at 29 fps instead of 38.
`[Water] web ripple fixed step` (page `?ripplestep=0`) restores one step a frame.
OT3-1196: `[Water] web ripple bodies` (page `?ripplebody=1`, off): a ring's size comes from the body's collision box and
its strength from the body's speed (`ripplebody.hpp`, new); the blobber's `positions` are vec4, the strength in w, in
the GLSL of both pipelines and in the WGSL. Off, every ring is 12 units and strength 1, the bytes as before.

### Waterfalls lit as water (OT3-1264)

`[Shaders] web white water` (page `?whitewater=1`, off): with PBR-lite, the ShaderVisitor gives the two waterfall textures and
the palace pools (`sceneutil/whitewater.hpp`, new) `whiteWater`, 0 at the scene root, and a smooth `matF0`/`matParams`.
`lib/material/whitewater.glsl` (new) then adds light from round the edge and from behind to the sun's (`doLightingPbr`) and
tilts the normal by the texture's streaks (`objects.frag`). No define.

### Foam where a waterfall lands (OT3-1257)

`[Water] web fall foam` (page `?fallfoam=1`, off): `Water` keeps the waterfalls of the loaded cells (`addWaterfall`, called for
all that comes into the scene, paged or not) and gives water.frag the six nearest feet that lie within 40 units of the
water (`fallfoot.hpp`, new) as `fallFoam[6]`/`fallFoamCount`; `lib/water/fallfoam.glsl` (new) draws froth from the water's own normal
map there. Only in the shader of the realistic water (`@webWaterRealism`), so no new define.

### Rings where a waterfall lands (OT3-1248)

`[Water] web fall ripples` (page `?fallripple=1`, off): `Water::update` stamps the ripple map at the feet of the nearest four of the
same list (two on the 512 map), within 1,100 units of the player, throbbing two to three times a second (`fallfoot.hpp` `ring`).
Nothing in the shaders. The map stays awake beside such a fall.

### Waterfalls gather speed (OT3-1274)

`[Models] mesh fall speed` (page `?fallspeed=1`, off): when `NifFileManager` loads one of the original's five waterfall meshes (by
the file's hash, `components/nif/fallflow.hpp`, new) it lays V out along the sheet by the time a fall takes. The scroll
(`NiUVController`) and the shaders stay as they are, so the far, paged falls have it too. Not under mesh cleanup.

### Hair without holes (OT3-1190)

`[Models] mesh fix hair` (page `?cleanhair=1`, off): the mesh fix list's entries with `switch: hair`, 16 blended hair models,
get an alpha test and keep the blending (`blend: keep`), so their clear texels write no depth. No shader.

### Small flames far off keep a least size (OT3-1195)

`[Shaders] web particle min pixels` (page `?farflame=1` = 3; 0, the default, as before): a particle system that shines, is blended by its own alpha and
whose largest particle would be narrower than that on the screen is drawn with each particle wider about its own middle
(at most 4 times) and its alpha divided by the square, the same light in all (a burnt-out flame gets brighter: `leastsize.hpp`). `NifOsg::ParticleSystem::getWiden` decides
per draw from the camera's matrices and viewport; WebGL2 changes the particles for the one OSG draw and puts them back,
WebGPU multiplies while it makes the quads. No shader. The NIF loader picks the systems; weather (`sky.cpp`) is left out.

### Splashes (OT3-1207)
`mwrender/bodysplashes.*` (new) throws the original's raindrops up and leaves its wading ring as foam on the water where a
body falls in and where an arrow or a bolt goes in. The rules are in `mwrender/bodysplash.hpp` (new, host-tested): read from
where each body is from frame to frame, so friends splash alike and nothing is sent. At most 240 drops and 160 patches.
`[Water] web body splash` (page `?bodysplash=1`), off. OT3-1215: `[Water] web wake foam` (page `?wakefoam=1`), off, leaves
the same patches behind who wades or swims. State as the rain's: no new shader on either renderer.

### Added normal and specular maps follow a scrolling diffuse (OT3-1242)
A normal or specular map the ShaderVisitor adds (`auto use object normal/specular maps`) gets a new
unit with no TexMat, so under a NIF UVController (waterfalls, lava, force fields) its relief stood
still. `createProgram` sets `normalMapFollowsDiffuse` / `specularMapFollowsDiffuse` when the
diffuse's unit has a TexMat and the map's has none (`mapFollowsDiffuse`), and `objects.vert` /
`groundcover.vert` then read the diffuse's coordinates. Desktop and web alike.
### Storm puffs fade near the eye (OT3-1260)
`sky.cpp` gives each weather particle system the loader made soft the near-eye fade
(`particleFade`, `softFalloffDepth` 450), so a 400-500-unit ash, blight or blizzard puff fades out
before the near plane instead of filling the screen for a frame. `[Shaders] weather particle eye
fade` (page `?eyefade=0`) turns it off. No shader change.
`[Shaders] web full dust` (page `?fulldust=1`, off; OT3-2838): that fade goes by the distance alone, over half a puff's size. The
other rule of `soft.glsl` multiplies by the angle to the normal, and a particle's normal is one fixed direction. `SoftEffectConfig::mByAngle
= false` hands the shader a negative `softFalloffDepth`; no uniform and no define more, but the shader's text is new, so a new WGSL bake.
`[Shaders] web steam fade` (page `?steamfade=1`, off; OT3-1266): the same fade for blended particles of 30 units and more (steam, mist,
smoke; not `meshes/e/`), within 1.5 times their size and at most 300 units. The NIF loader sets it (`steamEyeFade`).
`[Game] web ash stream` (page `?ashstream=1`, off; OT3-1272): the particles of ash and blight storms stay in the world as the player walks
(`stormanchor.hpp` `StormStream`), and new ones start farther along the player's way so that none are missing before a runner.
`[Shaders] web storm grit` (page `?grit=1`, off; OT3-1291): that many streaks of the storm's own flake in a box around the player, wrapped as
rain is, with the state and so the shader of the rain (`sky.cpp` `createStormGrit`, `stormgrit.hpp`). No new WGSL module.
`[Shaders] web rain splashes` (page `?splash=1` with `?shelter=1`, off; OT3-1256): drops break on the ground (`sky.cpp` `createRainSplashes`,
`compatibility/rainsplash.vert`/`.frag`). The vertex shader reads the height from the occlusion map, the first of ours to read a texture; the
land is in that map only while there are splashes (`PrecipitationOccluder::showLand`: upstream's holds none, a drop under it is unseen). On
WebGPU its texture is in bind group 2. One new program, two WGSL modules a define set (`permutations.mjs`), so it needs a bake.
`[Shaders] web rain lamps` (page `?rainlamps=1`, off; OT3-1232): the rain gets a light list and the define `rainPointLighting`
(`lib/core/lighting_vertex_impl.glsl`: a lamp lights a drop whichever way it faces, three times as much from behind). Two more WGSL programs,
with and without the roofs, so it needs a bake.
`[Shaders] web far rain` (page `?farrain=1` with `?shelter=1`, off; OT3-1228): two rings of streaks round the eye beyond the drops (`sky.cpp`
`createFarRain`, `compatibility/rainfar.vert`/`.frag`, no picture). The occlusion map then covers 1,900 units instead of 600. One new
program, two WGSL modules a define set, so it needs a bake.

### Particles lit from above (OT3-1320)
Every particle system has one normal, (1, 1, 1) of its model, so it is lit by how its object was turned. `[Shaders] web even light` (page
`?evenlight=1`, off) turns that normal to the sky for each camera (`particle.cpp` `turnNormal`, called by `drawImplementation` and by the WebGPU
bridge) for what light falls on (`webclamps.hpp` `isEvenlyLit`): not flames, spells or the smoke of lamps. No shader change, no bake.

`[Shaders] web even trails` (page `?eventrail=1`, off; OT3-3580, after OpenMW !5250): the particles one emitter makes in a frame are
born along its way since it last made some (`nifosg/eventrail.hpp`, host-tested), not all where it is now.

### Distant land fog clipped to the view distance
The page writes one `[Fog] distant land fog start/end` reference for every quality tier
(18432/24576 since OT3-958, against upstream's 40960 end), and each weather scales it (Foggy, Ashstorm, Blizzard, ...), so a weather's
visibility does not depend on the tier. `apps/openmw/mwrender/fogmanager.cpp` (OT3-917, through
`webfog.hpp`) then clips the result to the live view distance: when the fog would end beyond it,
both ends shrink so it ends at it. No tier, and no Options-slider distance, draws land unfogged to
the far plane.

`[Fog] web original storm` (OT3-3696, default false, `?stormsight=1`): in fog, ash, blight and blizzard, the four weathers whose fog stands
nearer than the original's, the land fog is the original's own: start = view * (1 - land fog depth), end = view, with a view of 7168
at most (`webfog.hpp` originalFog; fog keeps the day's depth at night). No aerial haze there, and the far plane of `web storm far` ends
just past it. `weather.cpp` blends the share and the depth in a change of weather. Other weathers do not change.
`[Fog] web original city fog` (OT3-3706, default false, `?cityfog=1`) does the same in every weather, in the cells that are rooms with a sky of their own:
Mournhold's five squares (`renderingmanager.cpp` setOriginalFog).

### Height-aware aerial haze under the land fog (OT3-1186)
`[Fog] web aerial haze` (default false; the page writes true on mid and high, `?volfog=0|1`) multiplies an
exponential haze into the linear land fog in `files/shaders/compatibility/fog.glsl` (both trees):
`1 - (1 - fog) * exp(-sigma * max(0, d - d0) * rho)`, with sigma and d0 scaled from the weather's visibility,
rho the mean density of an exponential atmosphere (scale height per weather) between the eye and the
surface, and the Morrowind.ini night land fog depth scaling sigma. The maths is `apps/openmw/mwrender/webaerial.hpp`
(new, pure); `fogmanager.cpp` computes the `aerialHaze` uniform (0 in interiors, underwater, with the setting off),
`weather.cpp` passes the night ratio and the scale height (`skyutil.hpp` WeatherResult), `renderingmanager.cpp`
sets it at the root. The lit surfaces pass their view position (`applyFogAtDistView`) for the height.

### Terrain composite maps: their matrix uniforms set, drawn with their own VAO, and checked on WebGL2 (OT3-811)
**Root cause of the black land, part 2 (the VAO fix below alone did not cure it: s992 on 73ca34a1
still drew the composite chunks black):** `terrain_composite.vert` is
`gl_Position = gl_ModelViewMatrix * gl_Vertex`. The web shader manager rewrites that to the uniform
`osg_ModelViewMatrix`, which State feeds per program, and OSG pushes its matrices into the bound
program only in `RenderLeaf::render` (`applyModelViewAndProjectionUniformsIfRequired`, after
`state.apply()`). The composite passes are drawn inside the renderer's own draw, outside any
RenderLeaf, and `terrain_composite` is never drawn by one, so its `osg_ModelViewMatrix` stayed at
GL's initial zero matrix: every vertex at (0,0,0,0), nothing rasterised, every map black with GL
error 0x0. On the web each pass now calls `applyModelViewAndProjectionUniformsIfRequired` after
`state.apply()` (the State's modelview there is the renderer leaf's identity, which is what desktop's
fixed-function matrix gives the passes). With `?terraindiag=1` a black map's line names what the
first pass's program held for `osg_ModelViewMatrix`, and the first map that reads fine logs one
`read fine` line with it.

**Part 1:** the web build forces vertex array objects on (the OSG patch's
`State`, since WebGL2 has no client arrays). With VAOs on, `Geometry::drawImplementation` binds no
VAO of its own: it writes its arrays into the *current* `VertexArrayState`, and only while that one
still requires them. Upstream's `CompositeMapRenderer::compile` calls each pass's
`drawImplementation` from inside the renderer's own `Drawable::draw`, whose VAS stops requiring
arrays after the renderer's first (empty) draw. Every composite pass on WebGL2 then drew with no
vertex arrays, and every composite map stayed black (s989 on 1d7e11cf: 58 rendered, 58 read
black, in Seyda Neen, Balmora and Vivec; the fog hid most of it). On the web each pass now goes
through `Drawable::draw` (its own VAO, as a RenderLeaf draws it), and the renderer's VAO is bound
again after the passes. Desktop runs without VAOs and keeps upstream's call.

s989 and s992 drew stretches of land around Balmora pure black on WebGL2 (lit on WebGPU), at the
same spots every run, with nothing in the logs. `components/terrain/compositemaprenderer.cpp` now
says, once per map, when a composite map a chunk draws was never rendered, lost the texture it was
rendered into, has no passes, or has an incomplete framebuffer, and publishes its counts as
`globalThis.__omwCompositeStats`. With `[Terrain] web composite check` (the page's
`?terraindiag=1`, set by s989 on its WebGL2 client) every finished map is read back (a row of level 0
and its 1x1 top mip): a black one is logged with what its passes sampled and rendered once more.
An immediate compile that could not finish now goes back to the queue (upstream dropped it, and the
chunk sampled an empty texture). `components/terrain/chunkmanager.cpp` logs a chunk built with
black vertex colours or degenerate normals.

### Capability detection & extension bridges
WebGL2 exposes many features that OSG probes for under desktop-GL extension-string names it never
finds. Rather than lose them, the OSG patch (`deps/src/osg/src/osg/GLExtensions.cpp`) force-enables
the core-in-WebGL2 capabilities and bridges the extension entry points via `EM_ASM`:
- **S3TC/DXT compression** — force-enabled so DXT textures upload *compressed*
  (`glCompressedTexImage2D`) instead of being CPU-decompressed to RGBA. ~4× less texture memory and
  bandwidth, and no per-texture decompress at load.
- **Depth-texture compare** (`sampler2DShadow`) — core in WebGL2 but exposes no `GL_ARB_shadow`
  string; force-enabled or every shadow lookup would be dropped.
- **VBOs + VAOs** — force-enabled together. A VAO replays a draw's attribute bindings in one call
  instead of N, cutting the JS↔wasm↔ANGLE round-trips that dominate WebGL per-draw CPU cost. (Both
  must be forced: a WebGL2 VAO can only reference buffer-backed attributes.)
- **Reverse-Z depth** — `EXT_clip_control` (Chrome 119+) is probed and its `clipControlEXT` entry
  point bridged, so the web build *does* run a reverse-Z depth buffer (better precision), confirmed
  by the boot log "Using reverse-z depth buffer".
- **Indexed draw buffers** (`glEnablei`/`glColorMaski`) — bridged from `OES_draw_buffers_indexed`
  for MRT per-attachment state.

### Odds and ends
`GL_QUADS` is gone in GLES, so the sky sun/moons draw as a `TRIANGLE_FAN`
(`apps/openmw/mwrender/skyutil.cpp`) and water as indexed triangles. The first-person viewmodel's
per-frame depth dance is skipped (`npcanimation.cpp`): at worst the viewmodel can clip into very
close geometry.
The opaque-depth copy before the transparent bin (`apps/openmw/mwrender/transparentpass.cpp`) runs
on the web too (OT3-962): FBO_Primary -> FBO_OpaqueDepth, same DEPTH32F_STENCIL8 textures, is a legal
WebGL2 blit (WebGL2 raises `GL_INVALID_OPERATION` only for a read framebuffer without depth, of
another format, or the draw framebuffer itself), so the scene FBO is bound as the read side and the
first copy is checked once (a failure latches the old no-copy draw). The web's depth targets sample
`NEAREST`: GLES 3.0 leaves a depth texture with a `LINEAR` filter incomplete, reading 0 (the far plane
under reverse-Z). So do RTTNode's depth attachments (`components/sceneutil/rtt.cpp`, OT3-1014): the
water's refraction depth (`refractionDepthMap`) read the far plane everywhere, so the water never
found a shore (no shore fade, the full depth tint in the shallows, no bump suppression), and
precipitation occlusion's `orthoDepthMap` (`apps/openmw/mwrender/precipitationocclusion.cpp`), which
let rain through roofs when `[Shaders] weather particle occlusion` is on. Both are NEAREST on the web;
WebGPU binds the real depth for them too (OT3-1012's `glReadsIncompleteDepth` follows the filter). Post-processing's depth (`omw_SamplerDepth`) is `Tex_Depth`, the whole scene's, as on
WebGPU; the transparent post-pass is not run on the web. Its rule for bodies is kept without it (OT3-2752, `animation.cpp`):
a body less than half solid writes no depth.
WebGL2 has no `GL_SAMPLES_PASSED` and the GLES3 OSG issues no occlusion query, so the sun flash and
the sun glare (faded by the sun's visible/total query pixels) would not be drawn. `[Video] web sun
glare = true` (the default since 2026-11-30; the page's `?sunglare=0` turns it off for one boot)
gives the sun's queries a `GridQueryGeometry` (`skyutil.cpp`, OT3-925): the quad drawn as 16 cells,
one boolean `ANY_SAMPLES_PASSED` query each, the passing-cell count standing in for the pixel count
(the WebGPU path's substitute), read a frame or more later (never a stall), with the query's depth
state PROTECTED against the sky root's OVERRIDE Depth. It calls WebGL2's own query functions
(`GLES3/gl3.h`) directly: `osg::GLExtensions` gets its query pointers from emscripten's
GetProcAddress, which maps `glGenQueries` to WebGL1's `EXT_disjoint_timer_query`
(`emscripten_glGenQueriesEXT`), absent on WebGL2 (the frame threw on `createQueryEXT`).
Under post-processing the web scene is single-sample (above), so the default game had no
anti-aliasing at all. `[Post Processing] edge antialiasing = true` (OT3-1068) has
`PostProcessor::loadChain` append `shaders/edgeaa.omwfx`, an FXAA-style edge pass written from
the published algorithm, after the user chain: internal (not in `chain`, Lua's `getChain` or the
HUD), kept last by `enableTechnique`, toggled live by the Options > Video > Detail checkbox
(`setEdgeAntialiasing`). It runs before the GUI, so menus and text stay sharp; WebGPU runs the
same pass from the WG5 WGSL bake. The page's `?postaa=0` turns it off for one boot.
OT3-3219: `[Post Processing] web calm leaves` (page `?calmleaves=1`, off) sets its `uSubpix` to 0.75 instead of 0.5.
OT3-3672, off by default (`[Post Processing] web world edges`, `?worldedge=1`): as the chain's last pass it draws on the
canvas, so under a render scale below 1 it looks for edges in a picture already enlarged and blurred. With the option it
draws into the ping-pong buffer that is free by then (scene size, no memory more), and `fullscreen_tri` (WebGPU:
`encodeBlit`) stretches that over the canvas: one more pass of one read a canvas point. At equal sizes nothing changes.
OT3-1192 (O3, with OT3-1133): `shaders/ssao.omwfx`, a depth-only half-resolution ambient occlusion
technique (8 taps, two depth-aware 5-tap blurs, two r16f targets), OFF by default. The page's
`?ssao=1` puts it first in the default chain (`ssao,adjustments`) on mid and high, `?ssao=force`
on low (QA). Its strength is the base value in interiors and under a sun and rises to
`uOvercast` times that when the sun is hidden by day (`omw.sunVis`, the weather's Glare_View), the
contact shade the shadow map stops giving once O1 skips it. No C++ changes: the pass is a plain
technique, baked into `openmw.data` and through the WG5 WGSL bake.
OT3-1115 (R3c): `shaders/godrays.omwfx`, half-resolution screen-space god rays (a radial blur of the
bright sky near the sun's screen position outdoors, of the window panes along the interior light's
direction indoors; by day, not underwater; two rgba16f half-resolution targets, 24 taps). The page puts it
in the default chain before `adjustments` on the high tier only (`godrays,adjustments`); `?godrays=0|1`
for one boot. No C++ changes: a plain technique, baked into `openmw.data` and through the WG5 WGSL bake.
The web scene is written to an 8-bit target and the `adjustments` pass then lifts it with the web's
gamma (1.2), so each dark 8-bit step lands 2-3 levels apart on screen and night gradients band
(88b3e8a1's s992 night stills had no pixel at green 1, 2, 5, 7, 9, 12, 15, 18, 22). `[Shaders] web
scene dither = true` (OT3-1104) defines `sceneDither` (`renderingmanager.cpp`; `getDefaultDefines`
keeps "0" for desktop): the scene shaders (objects, terrain, groundcover, water, sky, bs/default) add
half an 8-bit step of screen-fixed interleaved gradient noise (`lib/util/dither.glsl`, new) to the
final colour after the fog, and `adjustments.omwfx` adds the same to its own output through
`uDither`, which `PostProcessor::update` sets beside `uGamma`. The WebGPU corpus is baked with the
define on (`permutations.mjs`); the page's `?dither=0` turns both off for one WebGL2 boot.
`[Post Processing] web float scene` (OT3-1110, OFF by default; the page's `?floatscene=1`) renders
`Tex_Scene` as `RGBA16F` with a `GL_HALF_FLOAT` source type (WebGL2 rejects RGBA16F with
UNSIGNED_BYTE) when the WebGL2 context renders to float targets (`EXT_color_buffer_float`) or the
renderer is WebGPU, where `rgba16float` is core and the bridge takes Tex_Scene's format for its post
targets (`mwrender/webscene.hpp`, new; it logs `[pp] scene target rgba16f|rgba8`).
Under it the scene dither's define is "0", and `adjustments.omwfx` rolls the highlights off with a
shoulder on luminance (`uWhite` = `[Post Processing] web white point`, 2.0; `uShoulder` 0.6), which
is the identity at its default white point of 1 (every 8-bit scene). Steps 2-4 (all OFF by
default, float scene only): `[Post Processing] web filmic` sets `adjustments`' `uFilmic`, which draws
the scene through Khronos PBR Neutral with its toe off (the identity up to 0.88 display) after an
exposure from the sun and ambient key (`omw.sunColor + omw.ambientColor`, dimming only above 1, at
most to 0.75); `web eye adaptation` makes `PostProcessor::loadChain` put `shaders/eyeadapt.omwfx`
(new, internal like edgeaa) before the chain: a 16x16 log-luminance grid, a 1x1 log-average and a
1x1 exposure kept across frames in its own render targets (plain omwfx, so the WebGPU bridge records
it too; upstream's `hdr = true` path is not used), the exposure 0 inside a band of ordinary scene
brightness and clamped to `web adaptation brighten` / `web adaptation darken` stops outside it. The
page's `?hdr=1|0|tier`, `?filmic=0|1`, `?adapt=0|1`; its `omwHdrTierDefault` table (discrete GPUs,
Intel Arc, Apple M on; integrated, mobile, software off) applies only with `?hdr=tier` until
`OMW_HDR_TIER_DEFAULTS` is set.

---

## 2. Runtime — the browser owns the event loop

A native app calls `while (running) { frame(); }`. In a browser that would freeze the tab forever:
the page must return control to the event loop every frame.

- **Cooperative main loop.** `apps/openmw/engine.cpp` replaces the blocking loop with a
  `requestAnimationFrame`-paced pump (a `MessageChannel` driver + `emscripten_set_main_loop`). Frame
  pacing is handled there, so `components/misc/frameratelimiter.hpp` never calls `sleep_for` on the
  web (blocking the main thread trips the browser's "blocked main thread" warning and stalls audio).
- **The deliberately-leaked engine.** Emscripten's `simulate_infinite_loop` unwinds the C++ stack
  while the game keeps running from callbacks. `apps/openmw/main.cpp` therefore calls
  `engine.release()->go()` on the web so the `Engine` object outlives the unwind; its destructor
  would otherwise join worker threads on the main thread and deadlock. This is the correct pattern
  under Emscripten, not a leak in the usual sense — the runtime never exits (`EXIT_RUNTIME=0`).
- **Cooperative video.** Bink intro/menu videos can't run a nested blocking decode loop
  (`extern/osg-ffmpeg-videoplayer/`); frames are pumped from the main loop, and the GUI video widget
  (`apps/openmw/mwgui/videowidget.cpp`) re-binds its texture when the player swaps clips so a
  menu→intro transition doesn't leave a frozen first frame on screen.
- **Clean quit.** On quit the engine flushes `FS.syncfs`, notifies the JS harness
  (`window.__omwOnQuit`), and cancels the main loop (`apps/openmw/engine.cpp`).

---

## 3. Threading — one GL thread, careful partitioning

WebGL contexts have thread affinity, and OSG's default `DrawThreadPerContext` proxies GL calls to a
thread that doesn't exist under Emscripten, aborting at startup. The viewer is forced to
`SingleThreaded` (`apps/openmw/engine.cpp`), which makes the main thread the GL thread and dictates
everything else:

- **WorkQueue** (`components/sceneutil/workqueue.cpp`) runs a small pool of real worker threads that
  do **CPU-only** asset prep (NIF parsing, collision build). GL object compilation is handed to the
  main thread via OSG's `IncrementalCompileOperation`, whose budget is raised hard on the web
  (`apps/openmw/mwrender/renderingmanager.cpp`) so geometry entering the frustum on a camera turn
  compiles in-frame instead of popping in.
- **Lua** runs inline on the main thread (`apps/openmw/mwlua/worker.cpp`): with a single Lua thread
  the main thread would `condition_variable::wait` on the worker *every frame*, pure added latency in
  a main-thread-bound build.
- **Physics** uses one exclusive-locked async thread (`apps/openmw/mwphysics/mtphysics.cpp`); Bullet
  is built without `BT_THREADSAFE`, which is the right configuration at one worker.
- **Navmesh** uses the real DetourNavigator with a single background updater thread and the SQLite
  disk cache disabled (`apps/openmw/mwworld/worldimp.cpp`) — the cache's writer thread would proxy
  filesystem writes back to the main thread and starve it. The main thread never waits on navmesh
  generation.
- **Synchronous world load.** Cell data loads inline rather than via `std::async`
  (`apps/openmw/engine.cpp`); spinning on a future would deadlock against worker→main GL proxying.

The pthread pool (`PTHREAD_POOL_SIZE=8`) requires `SharedArrayBuffer`, which is why the page must be
cross-origin isolated (see §6).

---

## 4. Audio — OpenAL EFX over Web Audio

Emscripten's OpenAL is a Web Audio reimplementation with no `ALC_EXT_EFX` (environmental reverb and
filtering). `apps/openmw/mwsound/openaloutput.cpp` bridges the gap with an `EM_JS` shim that reaches
each source's Web Audio node graph directly and implements the effects natively: `AL_FILTER_LOWPASS`
→ `BiquadFilterNode` (the muffled/underwater sound), `AL_EFFECT_EAXREVERB` → `ConvolverNode` with a
synthesized impulse response from the reverb's RT60 decay. HRTF binaural panning is enabled by
default.

---

## 5. Filesystem, assets & persistence — ~800 MB with no disk

The engine reads game data as if from a local disk; the browser has none. Data is presented through
Emscripten's virtual filesystem and persisted in browser storage:

- **Engine resources** (shaders, ICU data, config) are preloaded into MEMFS in `openmw.data`.
- **Game data** (`.esm`, `.bsa`, audio/voice) is fetched on first run, cached in the **Cache API**,
  and mounted. The large BSA archives can be **lazily range-read** (`play/streamfs.js`) instead of
  copied into memory, keeping peak RAM bounded.
- **Bring your own Morrowind** — the launcher (`play/launcher.html`) can read a legally-owned
  `Data Files` folder straight off the user's disk via the **File System Access API**, streaming
  records on demand with no multi-gigabyte upload.
- **Settings, keybindings and (by default) saves** live in **IDBFS** (backed by IndexedDB) and survive
  reloads. Settings and Lua storage call `FS.syncfs` immediately on write
  (`components/settings/settings.cpp`, `apps/openmw/mwlua/luamanagerimp.cpp`) so a crash or tab close
  right after saving can't lose data — the periodic timer-based sync is only a backstop.
  The mods' Lua storage is also written by the page's periodic and lifecycle flush
  (`omw_save_settings`, `apps/openmw/engine.cpp`) when it changed, while a menu is open or the page
  is hidden: desktop OpenMW writes it only at exit, which never happens in a tab. Single player only
  (OpenTES3): `/userdata/config` is shared by every account online in that browser, so an online
  boot (`OPENMW_MP_URL`) leaves it to the Options window's save on close, as before. It is written
  straight from the values it keeps serialized (`components/lua/storage.cpp`), not through a Lua
  table copy (~0.5 s → tens of ms for a heavily modded game's several-MB storage).
- **Bring-your-own saves go to disk.** When the player grants read-write access to their `Data Files`
  folder, `play/index.html` mirrors the save directory to an `openmw-web-saves` subfolder in that folder
  via the File System Access API, so saves are real files that survive clearing browser data (like
  desktop OpenMW). If the folder is read-only for the session it transparently falls back to IDBFS.

---

## 6. Build & toolchain

- **Emscripten 6.0.1**, WebGL2 forced (`MIN_WEBGL_VERSION=2 MAX_WEBGL_VERSION=2 FULL_ES3=1`).
- **Exceptions:** `-fwasm-exceptions` (legacy wasm EH) — OpenMW relies on exceptions crossing OSG
  frames. `-flto` is **not** used: it crashes/miscompiles the boot path in wasm-ld on this stack.
- **Threads:** `-pthread -sPTHREAD_POOL_SIZE=8` with `SharedArrayBuffer`, which requires the page to
  be **cross-origin isolated** (`Cross-Origin-Opener-Policy: same-origin` +
  `Cross-Origin-Embedder-Policy: require-corp`; `play/server.py` sets these).
- **Memory:** `-sALLOW_MEMORY_GROWTH=1` over a tuned `INITIAL_MEMORY`, `-sMALLOC=mimalloc`.
- **The link is scripted out-of-band** (`wasm-build/link-openmw.sh`) because the final link needs
  runtime flags (preloaded FS, pthread pool, WebGL2) that break CMake's configure-time checks.
  `configure-openmw.sh` mirrors the memory/assertions flags only for CMake's own test executables.
- **Delivery:** artifacts are brotli-precompressed (`.br`); the ~42 MB wasm ships as ~11 MB on the
  wire. All hand-built dependencies are compiled `-pthread`; OSG's WebGL2 fixes live in
  `wasm-build/patches/osg-emscripten.patch`.

---

## 7. Known limitations

Honest boundaries of the port. None are correctness bugs; each is a documented trade-off.

- **Water reflections can't be hardware-antialiased.** The reflection render target is single-sampled:
  WebGL2 has no multisample *textures*, and the alpha-to-coverage MSAA-intermediate path only smooths
  alpha-test edges, not the opaque reflected geometry. So reflected shoreline/pillar edges alias into a
  faint stair-step. Mitigated with a small multi-tap blur on the reflection sample in `water.frag`
  (Emscripten-only). A true fix needs a bespoke multisample-renderbuffer resolve wired to the reflection
  camera like the main scene has.
- **Clustered lighting is unavailable** — it requires GLSL 430 SSBOs, which WebGL2 (GLSL ES 3.00) has no
  equivalent for. The engine detects this and falls back to the per-object-uniform shader light path, which
  is what the web build uses (per-pixel, unclamped falloff, up to `max lights` per object).
- **RTT color buffers are RGBA8** where desktop uses RGB (a few bytes/pixel more, no visual change) —
  WebGL2 rejects unsized RGB as a color-renderable FBO attachment.
- **Desktop Chrome / Chromium only.** Several workarounds are gated specifically to Chrome's ANGLE
  behavior; Firefox and Safari are untested. Mobile/touch is out of scope (no on-screen controls).

**Resolved since earlier drafts** (were limitations, now working):

- **Hardware MSAA works** (`?aa=N`, off by default). Two stacked OSG-on-GLES resolve bugs in
  `RenderStage.cpp` were patched — a compiled-out per-attachment resolve blit (COLOR_BUFFER0 folded into
  the main color-only blit; WebGL2 rejects MSAA depth resolve) and a null `ext->glBlitFramebuffer` (the raw
  WebGL2 symbol is called directly). Verified antialiased at `?aa=4`. SSAA (`?ss=N`) is also available.
- **Facial blink/talk animation is re-enabled.** `MorphGeometry`'s per-frame VBO rewrite was mis-uploading
  under ANGLE (heads rendered as a cone); the fix puts all morph arrays on one dedicated VBO like
  `RigGeometry`. Faces animate normally.
- **Post-processing works and ships on by default** (curated colour-grade + bloom-capable chain), with a
  working Options → Video → Gamma slider driving brightness.
- **Shadows are stable** — a single high-res (16384) cascade eliminated the cascade-transition "swim";
  world-locked texel grid, no crawl on movement.

---

## Modified upstream files (GPLv3 §5(a) manifest)

Files changed from upstream OpenMW base `bc1d9c97a3881bb961a0b74e6e49bbba772b86a1` as of 2026-07-13. Each carries a "Modified by Virtastic" notice.

New (non-upstream) additions, not listed below: `openmw/apps/openmw/mwmp/` (omw-mp/1
multiplayer client transport — WebSocket wrapper, NetManager, `openmw.mp` Lua package) and
`openmw/files/data/mp.omwscripts` + `openmw/files/data/scripts/mp/` (the multiplayer Lua
scripts; mirrored into `fsroot/resources/vfs/` for the web preload), and
`openmw/apps/mwmp_fuzz/` (OT3-745: a fuzz target for the mwmp inbound decode, built only with
`-DBUILD_MWMP_FUZZ=ON`).

`mwmp/luabindings.cpp` calls into unmodified upstream engine interfaces where multiplayer
needs a surface vanilla Lua does not expose; no upstream file is patched for these:
`MechanicsManager::setPlayerRace/setPlayerClass/resurrect/countDeaths/setDeaths` (M2/M4),
`WindowManager::executeInConsole` (M8 `ConsoleCommand`) and
`WindowManager::addVisitedLocation` (M7 `WorldMapExplored`).

- `openmw/CMakeLists.txt`
- `openmw/apps/openmw/CMakeLists.txt` — add_openmw_dir(mwmp …)
- `openmw/apps/openmw/engine.cpp`
- `openmw/apps/openmw/main.cpp`
- `openmw/apps/openmw/mwgui/birth.cpp`, `birth.hpp`, `class.cpp`, `class.hpp`, `race.cpp`, `race.hpp` — OT3-2365: `offer()`, the answer given before a reload
- `openmw/apps/openmw/mwgui/charactercreation.cpp`
- `openmw/apps/openmw/mwgui/chargenanswers.hpp` — new, OT3-2365
- `openmw/apps/openmw/mwgui/mainmenu.cpp`
- `openmw/apps/openmw/mwgui/mainmenu.hpp`
- `openmw/apps/openmw/mwgui/savegamedialog.cpp` — OT3-248: the OMW_WEBGPU engine keeps the save screenshot after the GL upload
- `openmw/apps/openmw/mwgui/settingswindow.cpp`
- `openmw/apps/openmw/mwgui/settingswindow.hpp`
- `openmw/apps/openmw/mwgui/tooltips.cpp` — OT3-3644: keeps whom the label over the picture names, for `mp.labelled`
- `openmw/apps/openmw/mwgui/videowidget.cpp`
- `openmw/apps/openmw/mwgui/videowidget.hpp`
- `openmw/apps/openmw/mwgui/windowmanagerimp.cpp`
- `openmw/apps/openmw/mwgui/windowmanagerimp.hpp`
- `openmw/apps/openmw/mwlua/luabindings.cpp` — register the `openmw.mp` package
- `openmw/apps/openmw/mwlua/luamanagerimp.cpp`
- `openmw/apps/openmw/mwlua/worker.cpp`
- `openmw/apps/openmw/mwmechanics/pathfinding.cpp`
- `openmw/apps/openmw/mwphysics/mtphysics.cpp`
- `openmw/apps/openmw/mwrender/animation.cpp`
- `openmw/apps/openmw/mwrender/camera.cpp`
- `openmw/apps/openmw/mwrender/characterpreview.cpp`
- `openmw/apps/openmw/mwrender/distortion.cpp` — OT3-963: under `OMW_WEBGPU` only, the distortion bin is handed to the WebGPU bridge (`MWRender::WebGpu::drawDistortionBin`), which records it into Tex_Distortion
- `openmw/apps/openmw/mwrender/fogmanager.cpp` — OT3-917: the weather's land fog is clipped to the view distance (`webfog.hpp`, new); OT3-1186: the aerial haze parameters (`webaerial.hpp`, new)
- `openmw/apps/openmw/mwrender/globalmap.cpp`
- `openmw/apps/openmw/mwrender/localmap.cpp` — OT3-982: under `OMW_WEBGPU` only, a local map camera keeps its frames while the WebGPU device is starting (`MWRender::WebGpu::holdOneShotRtt`)
- `openmw/apps/openmw/mwrender/npcanimation.cpp` — OT3-1185: the first-person root's `viewmodelDepth` (the arms' depth slice)
- `openmw/apps/openmw/mwrender/npcanimation.hpp` — OT3-1185: `viewmodelDepthOf`; OT3-1211: `VM_ShadowOnly`
- `openmw/apps/openmw/mwrender/ownshadow.cpp`, `ownshadow.hpp`, `ownshadowsteps.hpp` — OT3-1211 (new)
- `openmw/apps/openmw/mwrender/objects.cpp` — OT3-1108: the actors' draw counter (`window.__omwActorDraws`)
- `openmw/apps/openmw/mwrender/objects.hpp` — OT3-1108: `publishWebActorDraws`, `countWebActorDraws`
- `openmw/apps/openmw/mwrender/pingpongcanvas.cpp`, `pingpongcanvas.hpp` — OT3-3672: with `[Post Processing] web world edges` the last technique draws into the free buffer of the world's size, and that goes onto the canvas
- `openmw/apps/openmw/mwrender/postprocessor.cpp` — OT3-1068: the edge anti-aliasing pass (`shaders/edgeaa.omwfx`, new) appended after the chain; OT3-1104: `adjustments`' `uDither` from `[Shaders] web scene dither`; OT3-1110: `Tex_Scene` RGBA16F under `[Post Processing] web float scene`, `adjustments`' `uWhite` and `uFilmic`, `shaders/eyeadapt.omwfx` (new) before the chain under `web eye adaptation` with its `uBrighten`/`uDarken` and (OT3-3770) `uHigh` from `web snow eye`
- `openmw/apps/openmw/mwrender/precipitationocclusion.cpp` — OT3-1014: `orthoDepthMap` samples NEAREST on the web (a LINEAR depth texture is incomplete on WebGL2)
- `openmw/apps/openmw/mwrender/postprocessor.hpp`
- `openmw/apps/openmw/mwrender/renderingmanager.cpp` — OT3-1175: the `weatherLight` define from `[Shaders] weather light` and the `sunDirectness` uniform (the weather's Glare_View; 1 indoors; `openmw/files/shaders/lib/light/skylight.glsl` splits the sun into a shadowed beam and unshadowed sky light); OT3-1104: the `sceneDither` define from `[Shaders] web scene dither` (OT3-1110: off under the float scene)
- `openmw/apps/openmw/mwrender/renderingmanager.hpp` — OT3-1105: `setNight` defined in the .cpp (it tells the shadow counters)
- `openmw/apps/openmw/mwworld/weather.cpp`, `openmw/apps/openmw/mwrender/renderingmanager.cpp`, `renderingmanager.hpp` — OT3-3619: under `[Shaders] web low sky` (off, `?lowsky=1`) the sun's unshadowed sky share sinks with the hour as the original's light does (`openmw/apps/openmw/mwworld/nightlight.hpp` `skyOfHour`, `sinkSky`): the colour is turned down and `sunDirectness` raised, so the beam stays; no shader text; OT3-3778: under `web low night` (off, `?lowsky=1&lownight=1`) `setSunDirection` puts the unseen night sun's light at the original's height (`nightlight.hpp` `unseenHeight`)
- `openmw/apps/openmw/mwrender/webscene.hpp` — OT3-1110: new, the scene target's format, the dither under it and the shoulder's white point
- `openmw/apps/openmw/mwrender/ripples.cpp`
- `openmw/apps/openmw/mwrender/ripples.cpp` — OT3-1174: the map's layout from `[Water] ripple map size`, the sleep and the waking clear
- `openmw/apps/openmw/mwrender/ripples.hpp` — OT3-1174: `getRTTSize`, `getWorldScaleFactor`, the sleep state
- `openmw/apps/openmw/mwrender/smoothmap.hpp` — OT3-1520: new, the world map between its nine heights a cell and its coast without steps (host-tested); `globalmap.cpp` `drawSmooth`, `[Map] web smooth world map`, page `?smoothmap=1`, off
- `openmw/apps/openmw/mwrender/bodysplash.hpp`, `bodysplashes.cpp`, `bodysplashes.hpp`, `ripplesimulation.cpp`, `ripplesimulation.hpp` — OT3-1207: splashes of bodies, arrows and bolts
- `openmw/apps/openmw/mwrender/ripplestep.hpp` — OT3-1174: new, the map's layouts and sleep rule (host-tested)
- `openmw/apps/openmw/mwrender/objectpaging.cpp`, `openmw/components/sceneutil/riggeometry.cpp` — OT3-1408 (after OpenMW !5930): a paged copy of a skinned shape stands in the pose of its bones (`RigGeometry::createPosedCopy`, once a chunk), `[Terrain] object paging pose`, page `?farpose=1`, off
- `openmw/apps/openmw/mwrender/gridease.hpp` — OT3-1408: new, how much of its movement a banner or a silt strider shows after its cell came in and before it goes out (host-tested); `animation.cpp` `EaseToFilePose`, `[Terrain] object paging ease motion`, page `?swapease=1`, off
- `openmw/apps/openmw/mwrender/ripplebody.hpp` — OT3-1196: new, a ring's size and strength from the body and its speed (host-tested)
- `openmw/apps/openmw/mwrender/ripplesimulation.cpp` — OT3-1196: asks it for every body and arrow
- `openmw/apps/openmw/mwrender/fallfoot.hpp` — OT3-1257: new, where the waterfalls of the original meet the water, OT3-1248: and how they stir it (host-tested); `water.cpp`, `renderingmanager.cpp` and `mwworld/scene.cpp` keep the list
- `openmw/apps/openmw/mwrender/screenshotmanager.cpp`
- `openmw/apps/openmw/mwrender/sky.cpp`
- `openmw/apps/openmw/mwrender/skyutil.cpp` — OT3-925: behind `[Video] web sun glare` (on by default since 2026-11-30; WebGL2's own query calls, not OSG's EXT-mapped pointers), the sun's occlusion queries run as boolean `ANY_SAMPLES_PASSED` queries on a 4x4 grid of the sun quad (`sunquerygrid.hpp`, new), so WebGL2 can draw the sun flash and glare
- `openmw/apps/openmw/mwrender/transparentpass.cpp` — OT3-962: the opaque-depth blit runs on the web; OT3-984: under `OMW_WEBGPU` only, the WebGPU bridge writes the opaque depth instead (`MWRender::WebGpu::copyOpaqueDepth`), when a later draw samples it
- `openmw/apps/openmw/mwrender/water.cpp` — OT3-1014: the refraction's shader clip plane is the clip node's (clipFudge and flip included); OT3-1016: the reflection's too (its old world-space plane kept the other side of the mirrored view); OT3-3577: the mirror and the refraction are not drawn in a frame that shows no water (`WaterPicture`, `[Water] web skip unseen pictures`, page `?watercull=0`); OT3-1529: the refraction can end at a distance (`[Water] web refraction distance`, off, page `?refrdist=1`)
- `openmw/apps/openmw/mwsound/openaloutput.cpp`
- `openmw/apps/openmw/mwsound/soundmanagerimp.cpp`
- `openmw/apps/openmw/mwsound/soundmanagerimp.hpp`
- `openmw/apps/openmw/mwstate/statemanagerimp.cpp`
- `openmw/apps/openmw/mwworld/globals.cpp`
- `openmw/apps/openmw/mwworld/globals.hpp`
- `openmw/apps/openmw/mwworld/scene.cpp`
- `openmw/apps/openmw/mwworld/worldimp.cpp`
- `openmw/cmake/CheckBulletPrecision.cmake`
- `openmw/components/CMakeLists.txt`
- `openmw/components/crashcatcher/crashcatcher.hpp`
- `openmw/components/debug/debugging.cpp`
- `openmw/components/debug/debuglog.cpp`
- `openmw/components/detournavigator/asyncnavmeshupdater.cpp`
- `openmw/components/detournavigator/asyncnavmeshupdater.hpp`
- `openmw/components/detournavigator/navmeshmanager.cpp`
- `openmw/components/esm3/cellref.cpp`
- `openmw/components/files/configurationmanager.cpp`
- `openmw/components/files/fixedpath.hpp`
- `openmw/components/files/linuxpath.cpp`
- `openmw/components/files/linuxpath.hpp`
- `openmw/components/fx/lexer.cpp` — OT3-1063 (finding 026): `//` and `/* */` comments are skipped between and inside the blocks, not only in a shader's body (edgeaa.omwfx opens with the licence header and failed to parse at line 1)
- `openmw/components/fx/pass.cpp`
- `openmw/components/fx/stateupdater.cpp`
- `openmw/components/fx/stateupdater.hpp`
- `openmw/components/fx/technique.cpp`
- `openmw/components/lua/serialization.cpp`
- `openmw/components/lua/serialization.hpp`
- `openmw/components/lua/storage.cpp`
- `openmw/components/lua/storage.hpp`
- `openmw/components/misc/frameratelimiter.hpp`
- `openmw/components/misc/thread.cpp`
- `openmw/components/myguiplatform/myguirendermanager.cpp`
- `openmw/components/myguiplatform/myguirendermanager.hpp`
- `openmw/components/myguiplatform/myguitexture.cpp` — OT3-248: the OMW_WEBGPU engine keeps GUI images after the GL upload
- `openmw/components/nifosg/controller.cpp`
- `openmw/components/nifosg/leastsize.hpp` — OT3-1195: new, how much wider a far flame is drawn (host-tested)
- `openmw/components/nifosg/nifloader.cpp`
- `openmw/components/nifosg/particle.cpp`, `particle.hpp` — OT3-1195: a far flame's particles wider and dimmer for the draw
- `openmw/components/resource/imagemanager.cpp`
- `openmw/components/sceneutil/color.cpp`
- `openmw/components/sceneutil/depth.cpp`
- `openmw/components/sceneutil/lightcut.hpp` — OT3-1071: new, the stable light cut
- `openmw/components/sceneutil/lightmanager.cpp`
- `openmw/components/sceneutil/lightmanager.hpp` — OT3-1071/1049: the held light ids and the view a list was picked for
- `openmw/components/sceneutil/morphgeometry.cpp`
- `openmw/components/sceneutil/mwshadowtechnique.cpp` — OT3-1105: `__omwShadowStats` (TEST builds); OT3-3673: a resize lets the kept map sizes go
- `openmw/components/sceneutil/mwshadowtechnique.hpp` — OT3-1105: `setWebShadowNight`, the recorded map extents
- `openmw/components/sceneutil/rtt.cpp` — OT3-1014: RTT depth attachments sample NEAREST on the web (the water's refraction depth)
- `openmw/components/sceneutil/screencapture.cpp`
- `openmw/components/sceneutil/shadow.cpp`
- `openmw/components/sceneutil/stateupdater.cpp`
- `openmw/components/sceneutil/waterutil.cpp`
- `openmw/components/sceneutil/workqueue.cpp`
- `openmw/components/sdlutil/sdlinputwrapper.cpp`
- `openmw/components/sdlutil/sdlvideowrapper.cpp`
- `openmw/components/settings/settings.cpp`
- `openmw/components/settings/categories/water.hpp`
- `openmw/apps/openmw/mwrender/water.hpp`
- `openmw/apps/openmw/mwrender/fogmanager.hpp`
- `openmw/components/shader/shadermanager.cpp` — OT3-1104: `sceneDither` "0" in `getDefaultDefines`
- `openmw/components/shader/shadermanager.hpp`
- `openmw/components/shader/shadervisitor.cpp`
- `openmw/components/shader/shadervisitor.hpp`
- `openmw/components/std140/ubo.hpp`
- `openmw/components/terrain/chunkmanager.cpp` — OT3-811: composite maps know their chunk; a chunk built with black vertex colours or degenerate normals is logged
- `openmw/components/terrain/compositemaprenderer.cpp` — OT3-917: the composite map's mip chain is rebuilt from the finished level 0 on WebGL2; OT3-248: the OMW_WEBGPU engine records the layer passes into the WebGPU texture; OT3-811: each pass gets the State's modelview/projection uniforms (`applyModelViewAndProjectionUniformsIfRequired`, as a RenderLeaf does) and is drawn through `Drawable::draw` on the web (its own VAO); together the root cause of the black composite maps, per-map checks and counts, the `web composite check` readback, unfinished immediate compiles re-queued
- `openmw/components/terrain/compositemaprenderer.hpp` — OT3-811: a composite map's chunk and render state
- `openmw/components/terrain/terraindrawable.cpp` — OT3-248: the OMW_WEBGPU engine hands self-culling terrain drawables to the WebGPU recorder; OT3-811: a main-camera cull checks the chunk's composite map was rendered into the texture it samples; OT3-3578: the box round the water of a chunk is widened to the north too (upstream merge request 5856 has the same mend)
- `openmw/components/terrain/watercull.hpp` — OT3-3577: new, whether a level rectangle of water shows in the picture, exactly, and in which frame that was asked (host-tested); `heightcull.hpp` holds the answer, `quadtreeworld.cpp` gives it, with the cells that have no land; `sceneutil/rtt.hpp` `isNeeded` asks for it
- `openmw/components/settings/categories/terrain.hpp` — OT3-811: `[Terrain] web composite check`
- `openmw/components/settings/categories/shaders.hpp` — OT3-1104: `[Shaders] web scene dither`
- `openmw/components/settings/categories/camera.hpp` — OT3-1185: `[Camera] web viewmodel depth`
- `openmw/components/settings/categories/postprocessing.hpp` — OT3-1110: `[Post Processing] web float scene`, `web white point`, `web filmic`, `web eye adaptation`, `web adaptation brighten`, `web adaptation darken`; OT3-3770: `web snow eye`
- `openmw/components/settings/categories/shaders.hpp`, `openmw/apps/openmw/mwrender/renderingmanager.cpp` (configureAmbient) — OT3-3771: `[Shaders] web room colour`, the lift of a dark room by `webclamps.hpp` ambientLift
- `openmw/components/settings/categories/shaders.hpp` — OT3-1170: `[Shaders] enchant glow emissive`
- `openmw/components/settings/categories/water.hpp` — OT3-1174: `[Water] ripple map size`, `web ripple sleep`; OT3-1180: `web ripple fixed step`; OT3-1196: `web ripple bodies`; OT3-3643: `web water hue`; OT3-1257: `web fall foam`; OT3-1248: `web fall ripples`
- `openmw/components/sceneutil/util.cpp` — OT3-1170: the enchantment glow's own slot (`glowMap`/`glowMapColor`, `enchantGlowNames`)
- `openmw/components/sceneutil/util.hpp` — OT3-1170: `GlowUpdater::mColorUniform`, `enchantGlowNames`
- `openmw/extern/osg-ffmpeg-videoplayer/audiodecoder.cpp`
- `openmw/extern/osg-ffmpeg-videoplayer/include/osg-ffmpeg-videoplayer/videostate.hpp`
- `openmw/extern/osg-ffmpeg-videoplayer/videoplayer.cpp`
- `openmw/extern/osg-ffmpeg-videoplayer/videostate.cpp`
- `openmw/files/data/CMakeLists.txt` — list the mp.omwscripts scripts
- `openmw/files/data/mygui/openmw_settings_window.layout`
- `openmw/files/data/shaders/adjustments.omwfx` — OT3-1104: `uDither`, half an 8-bit step of noise on the output; OT3-1110: the highlight shoulder (`uWhite`, `uShoulder`; the identity at `uWhite` 1) and the filmic curve (`uFilmic`, `uKeyStrength`, `uKeyMin`; off at `uFilmic` 0); `shaders/eyeadapt.omwfx` (new, both copies)
- `openmw/files/data/shaders/bloomlinear.omwfx`
- `openmw/files/shaders/compatibility/bs/default.frag`
- `openmw/files/shaders/compatibility/bs/default.vert`
- `openmw/files/shaders/compatibility/bs/nolighting.frag`
- `openmw/files/shaders/compatibility/bs/nolighting.vert`
- `openmw/files/shaders/compatibility/groundcover.frag`
- `openmw/files/shaders/compatibility/groundcover.vert`
- `openmw/files/shaders/compatibility/objects.frag`
- `openmw/files/shaders/compatibility/objects.vert`
- `openmw/files/shaders/compatibility/shadows_fragment.glsl`
- `openmw/files/shaders/compatibility/sky.frag`
- `openmw/files/shaders/compatibility/terrain.frag`
- `openmw/files/shaders/compatibility/terrain_layers.frag` — OT3-1073: new, a chunk's layers four to a pass
- `openmw/files/shaders/compatibility/terrain.vert`
- `openmw/files/shaders/compatibility/water.frag`
- `openmw/files/shaders/lib/util/dither.glsl` — OT3-1104: new, the scene write's dither (objects, terrain, groundcover, water, sky, bs/default call it)
- `openmw/files/shaders/lib/core/fragment.glsl`
- `openmw/files/shaders/lib/core/fragment_multiview.glsl`
- `openmw/files/shaders/lib/core/lighting_fragment.glsl`
- `openmw/files/shaders/lib/core/lighting_fragment_impl.glsl`
- `openmw/files/shaders/lib/core/lighting_fragment_legacy.glsl`
- `openmw/files/shaders/lib/core/lighting_vertex.glsl`
- `openmw/files/shaders/lib/core/lighting_vertex_impl.glsl`
- `openmw/files/shaders/lib/core/lighting_vertex_legacy.glsl`
- `openmw/files/shaders/lib/core/vertex.glsl`
- `openmw/files/shaders/lib/core/vertex.h.glsl`
- `openmw/files/shaders/lib/core/vertex_multiview.glsl`
- `openmw/files/shaders/lib/light/bindings-legacy.glsl`
- `openmw/files/shaders/lib/light/bindings.glsl`
- `openmw/files/shaders/lib/light/clamp.glsl`
- `openmw/files/shaders/lib/light/util.glsl`
