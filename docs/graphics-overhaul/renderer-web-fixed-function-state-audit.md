# Web renderer: an audit of runtime fixed-function state (pass 71)

Pass 70 (OT3-1538) proved that a runtime `osg::Material` change never reaches the shader on the web. The reason is
that ShaderVisitor copies the material into the flat `osg_FrontMaterial_*` uniforms once, and GLES
`Material::apply` only sets `osg_Color`. This pass looks for the same class of bug everywhere else: state the engine
changes at runtime through a fixed-function OSG object that the web shader path ignores. It is a code read only,
with one data scan of the retail BSAs (`play/mwdata`). Notes only; the fixes are in tickets.

Two facts decide every row:
- **The web shaders read only these fixed-function inputs:** `gl_FrontMaterial` (flat `osg_FrontMaterial_*`),
  `gl_Fog` (flat `osg_Fog_*`), `gl_TextureMatrix[n]` (identity, unless the permutation's `textureMatrixUniforms`
  lists the unit, OT3-923/924) and `gl_Color`. This is the full `gl_*` list in `files/shaders`. There is no
  LightModel, point size, clip plane or alpha function among them: lights are already uniform buffers, the clip
  plane is the `clipPlane` uniform (OT3-1014), and the alpha test is the `alphaFunc` define plus the `alphaRef`
  uniform (RemovedAlphaFunc), which desktop uses too.
- **Real GL raster state works on both renderers.** That covers BlendFunc, BlendEquation, Depth, CullFace,
  FrontFace, ColorMask and PolygonOffset: GLES has them, and the WebGPU bridge reads each of them per draw
  (`osg_wgpu_bridge.cpp` glStateOf, about line 1540). The bridge maps the constant blend factors too, but no
  shipped code or `.omwfx` uses BlendColor.

## Results

| state | who changes it at runtime | WebGL2 | WebGPU | verdict |
|---|---|---|---|---|
| Material alpha (TransparencyUpdater, AlphaController) | `animation.cpp` 439-477, `controller.cpp` 500 | ignored | ignored | **OT3-1538** (pass 70) |
| Material colour (MaterialColorController) | `controller.cpp` 543-602 | reaches the shader, but through a **shared** uniform | same | **F2, OT3-1540 (P2)** |
| Sky material (Sun, Atmosphere, Cloud, glare, moons) | `skyutil.cpp` | `syncSkyMaterialUniforms` mirrors it | same | OK |
| Weather particle AlphaFader | `sky.cpp` 137-160 | ignored | ignored | no-op on both renderers for vanilla (F5) |
| Enchant glow (GlowUpdater) | `sceneutil/util.cpp` | `envMapColor` uniform plus texture swaps | same | OK |
| TexMat: UVController, clouds, terrain, static NIF | controller.cpp 333-375, skyutil 714-733, terrain/material.cpp, shadervisitor 315-333 | uniform per stateset | permutations carry the define | OK (OT3-923/924) |
| TexMat in the **shadow caster** | `mwshadowtechnique.cpp` 956 | identity | identity | F4, OT3-1542 (P3) |
| Fog: scene (StateUpdater) | `stateupdater.cpp` 150-189 | mirrored every frame | same | OK |
| Fog: local map off | `localmap.cpp` 895-913 | OVERRIDE uniforms | same | OK (fixed earlier) |
| Fog: **refraction camera off** | `water.cpp` 310-317 | ignored, so fogged | ignored | **F1, OT3-1541 (P3)** |
| Fog: character preview off | `characterpreview.cpp` 264 | not under sceneRoot, so the uniforms are unset (0) and linear fog gives 0 | same | OK while `exponential fog = false` (with exponential fog the doll would go black: 0/0) |
| Fog: NiFogProperty (NifOsg::Fog, fog off) | `nifloader.cpp` 2626-2652 | ignored | ignored | no vanilla mesh has one (0 hits in the 3 BSAs); mods only |
| Default material (no osg::Material) | `shadervisitor.cpp` 684-713 compared with `renderingmanager.cpp` 388 | 0.8/0.2 | same | F3, OT3-1542 (P3) |
| Material read on the CPU (shadow-cast cut, transparent depth pre-pass) | `shadowsbin.cpp` 90, `transparentpass.cpp` 217 | correct (reads the object) | same | consistent, but see F6 |
| ColorMask (first-person depth pre-pass), PolygonOffset (ripples) | `npcanimation.cpp` 334, `ripplesimulation.cpp` 66 | GL state | bridge reads them | OK |
| LineWidth, Point | navmesh and path debug draws only | n/a | n/a | debug only |

## Findings

**F2: MaterialColorController writes a uniform that every instance shares. P2, OT3-1540, both renderers.**
`SceneUtil::CopyOp` (clone.cpp:21) deep-copies nodes, callbacks and user data, but not statesets. So every instance
of a NIF shares the template's drawable StateSet and the Uniform objects ShaderVisitor put there.
`StateSetUpdater::applyUpdate` makes its two buffers with `SHALLOW_COPY`, so they keep those same objects.
`MaterialColorController::apply` then calls `stateset->getUniform("osg_FrontMaterial_*")->set(v)`, which writes the
**shared** uniform. Every instance draws the value of whichever instance updated last, and a new instance starts
from the leftover. On desktop each updater gets its own Material clone (setDefaults), so the bug is web-only.
UVController shows the correct pattern: it adds a new Uniform per stateset in setDefaults.
Visible effect: colour-animated VFX or meshes at different phases (the same spell effect started at different
times on two actors, per-instance pulses) all show one colour.
**This also bears on OT3-1538:** its spec says to push the AlphaController diffuse into `getUniform(...)`. Done
that way, one fading object would fade every copy. A comment on OT3-1538 says so.

**F1: the water refraction RTT is fogged on the web. P3, OT3-1541, both renderers.** The refraction camera turns fog
off with an `osg::Fog` (start = end = 1e7) set OFF|OVERRIDE. On GLES that attribute does nothing. The camera draws
sceneRoot, whose StateUpdater sets the `osg_Fog_*` uniforms, so the refraction comes out fogged. water.frag then
fogs the surface a second time. In fog, rain or ash, water bottoms wash toward the fog colour. Localmap had the same
bug and already has the fix (three OVERRIDE uniforms); the refraction camera needs the same lines. Effort S. The
finding goes away if OT3-1529 removes this RTT.

**F3: the default material does not match desktop. P3, OT3-1542.** Desktop drawables without a material inherit
sceneRoot's material (ambient 1, diffuse 1, specular 0). On the web, ShaderVisitor runs per subgraph, never sees
that material, and feeds GL's 0.2/0.8 instead (commit 83e286d7c's "parity" assumed the GL default). Material-less
geometry is therefore darker. Vanilla content is barely affected: all 7279 geometry NIFs in Morrowind, Tribunal and
Bloodmoon have a NiMaterialProperty (a file-level scan, not per shape). Mods and engine-made geometry are what gets
hit. Terrain does not go through ShaderVisitor at all: it reads vertex colours (colorMode 2), and its emission,
specular and shininess are unset (0), which matches desktop.

**F4: shadow casters ignore the texture matrix. P3, OT3-1542.** `shadowcasting.vert` reads `gl_TextureMatrix[0]`,
and the shadow program never gets `textureMatrixUniforms`, so it uses identity on the web. A UV-animated,
alpha-tested caster casts an unscrolled cut-out. This is rare in vanilla.

**F5: AlphaFader on weather effects is a no-op on both renderers (no ticket).** ashcloud, blightcloud, snow and
blizzard contain only particles (BSA scan), and nifloader gives particles `AMBIENT_AND_DIFFUSE` (applyDrawableProperties
with hasVertexColors = true, line 1469). So `getDiffuseColor()` returns the vertex colour on desktop as well, and the
fade comes from WeatherAlphaOperator on the CPU, which works on the web. Only modded weather meshes with real
geometry would differ.

**F6: the shadow and draw cut for faded actors (folds into OT3-1538).** The shadow-cast cut (`shadowsbin`) and the
transparent depth pre-pass (`transparentpass`) read the CPU Material, so a 0.05-alpha actor casts no shadow and
skips the pre-pass, while OT3-1538 still draws it solid. The caster shader's `gl_FrontMaterial.diffuse.a` is the
same stale uniform. Once OT3-1538 lands with per-updater uniforms, all three agree again.

## Priority

Nothing new is P1. OT3-1538 stays the P1. F2 is P2 because it is a real per-instance colour bug, and it must be
known before anyone implements OT3-1538. F1, F3 and F4 are P3. Every fix needs an engine rebake. To prove F2, read
one frame with two instances of the same colour-animated VFX at different phases. To prove F1, A/B a foggy coast.
