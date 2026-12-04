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

**F1: the water refraction RTT is fogged on the web. P3, OT3-1541, both renderers.** **Superseded if OT3-1529 lands** (pass 127): the upstream !5501 port deletes the refraction RTT and its camera, so there is nothing left to fog; RF1 is needed only if OT3-1529 does not go ahead (see `upstream-refraction-rtt-removal.md`, conflict 4). The ticket stays open until then. The refraction camera turns fog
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

## Implementation specs (pass 72)

Line numbers are on `ce8643f07`. Each item is web-only (`#ifdef __EMSCRIPTEN__`), needs an engine rebake (C++
only, no peer change) and lands as its own commit. The other agent's OT3-1538 AlphaController rework
(controller.cpp 495-516) is **not** part of these specs. MC1 only fixes the contract both controllers share.

### MC1: OT3-1540, a per-stateset colour uniform for MaterialColorController

- **Where:** `openmw/components/nifosg/controller.cpp`, `MaterialColorController::setDefaults` (543-547) and
  `::apply` (549-608). Pattern to copy: `UVController::setDefaults` (333-345), which adds a new Uniform per stateset.
- **Change:**
  1. Add a file-local helper `const char* materialUniformName(TargetColor)` (Diffuse -> `osg_FrontMaterial_diffuse`,
     Specular -> `_specular`, Emissive -> `_emission`, Ambient/default -> `_ambient`). The switch in `apply`
     uses it instead of assigning `uniformName` per case.
  2. In `setDefaults`, keep the material clone. Under `__EMSCRIPTEN__`, also run
     `stateset->addUniform(new osg::Uniform(materialUniformName(mTargetColor), <base colour>))`, where the base
     colour comes from `mBaseMaterial` for the target (`getDiffuse/getSpecular/getEmission/getAmbient(FRONT_AND_BACK)`).
     `StateSetUpdater::applyUpdate` (statesetupdater.cpp 22-31) calls `setDefaults` on each of its two
     SHALLOW_COPY buffers, so each buffer of each instance gets its own Uniform. The name is the same as the
     ShaderVisitor uniform, so it replaces that uniform in this stateset and leaves the template's alone.
  3. `apply` (601-604) stays the same. `getUniform` now returns the per-stateset object.
- **Contract with OT3-1538 (for the other agent, not done here):** NiAlphaController and NiMaterialColorController
  share one `CompositeStateSetUpdater` (nifloader.cpp 1042-1063), so both can write `osg_FrontMaterial_diffuse`
  in the same stateset. Each `apply` must push the **whole** Vec4 it read back from the stateset's osg::Material
  after its own write (as both do now), never a value rebuilt from the uniform. Whichever controller's
  `setDefaults` runs last owns the single Uniform. The Material is shared through the clone, so RGB and A stay
  consistent. The TransparencyUpdater's OVERRIDE uniforms on a parent still win, as its OVERRIDE material does on
  desktop.
- **Rollback:** a `[Shaders] web per instance material uniforms` setting (default true), mapped in
  `play/streamfs.js engineOpts` (pattern: `mipgen`, 1061-1083) as `?mcuniform=0|1`. Off brings back the old
  shared-uniform behaviour. Read the setting once at controller construction, not per frame.
- **Static test:** `server/test/material-color-uniform.test.ts` (shape of `runtime-alpha-uniforms.test.ts`). It
  asserts that `MaterialColorController::setDefaults` calls `addUniform(new osg::Uniform(` inside
  `__EMSCRIPTEN__`, and that `apply` gets its name from the helper. It fails on the current code.
- **Parity check (one frame, both renderers):** s990 with `MEASURE_LOOK_TICKETS=1540`, a new plan entry. Spawn
  two copies of one colour-animated VFX (a spell hit with a NiMaterialColorController, for example the
  restoration or destruction cast VFX found by a BSA scan) 0.5 s apart on two actors standing side by side.
  Read the centre colour of each: base = equal within 1/255, `?mcuniform=1` = different, matching their
  phase in the NIF keys. Then `?mcuniform=0` against base: identical.
- **Measurement:** draw cost. Each colour-animated draw now uploads one extra vec4 per draw (the pointer
  differs per instance, so OSG's dedup misses it). This affects only a few VFX draws. s989 within noise.
- **Risks:** checked, not a blocker. `applyDrawableProperties` (nifloader.cpp 2689, 2899) sets the material on
  the same node whose stateset the composite swaps (callback added at 846-855, buffers copied from
  `node->getOrCreateStateSet()` at statesetupdater.cpp 28). ShaderVisitor writes its material uniforms into
  that stateset too, so the per-stateset uniform replaces the shared one by name in the same place, with no
  inheritance question. Remaining risk: a pass that re-runs ShaderVisitor on a live instance (none known)
  would re-add the shared uniform. Effort S (half a day plus the s990 plan entry).

### RF1: OT3-1541, turn fog off in the refraction camera on the web

- **Where:** `openmw/apps/openmw/mwrender/water.cpp`, `Refraction::setDefaults` (302-325). Fog-off attribute at
  310-317. The fix to copy is `localmap.cpp` 900-913.
- **Change:** after line 317, under `__EMSCRIPTEN__`, add the three uniforms to `camera->getOrCreateStateSet()`
  with `ON|OVERRIDE`: `osg_Fog_start` 1e7, `osg_Fog_end` 1e7, `osg_Fog_scale` 0. This gives `fogValue` 0 for
  linear fog ((dist - 1e7) * 0, clamped) and for exponential fog (`max(0, dist - 5e6)` is 0 at any distance in
  view). `StateUpdater::apply` (stateupdater.cpp 177-189) keeps writing the sceneRoot uniforms, and the camera's
  OVERRIDE ones beat them.
  The WebGPU bridge's `leafUniform` honours OVERRIDE since OT3-1538 (82dc48752), and the local map already
  relies on it there.
- **Not changed:** sky blending (`@skyBlending` in fog.glsl 25-32) runs in the refraction pass on desktop too.
  Underwater fog is water.frag's own and also matches desktop.
- **Rollback:** `?refrfog=1` -> `[Water] web refraction fog` (default false: fog off, as on desktop), mapped in
  streamfs.js. True skips the three uniforms.
- **Static test:** add to an existing water static test, or create `server/test/refraction-fog-off.test.ts`.
  It asserts the three OVERRIDE uniforms in `Refraction::setDefaults` under `__EMSCRIPTEN__`.
- **Parity check:** a foggy coast at s990 (rain or ash weather, about 3,000 units from shallow water, camera
  looking at the bottom). A/B base vs `?refrfog=1` on both renderers. The seabed's mean luminance distance from
  the fog colour must grow with the fix. It must also be close to a desktop reference from the same place if one
  exists (none is recorded; the local-map fix is the precedent). A clear noon still at the same place must be
  bit-identical within 1/255, because the fog end is beyond the refraction's reach.
- **Measurement:** none (three uniforms at camera level, so no draw cost). It folds into batch item 25's
  `norefr` run only if OT3-1529 keeps the RTT.
- **Risks:** none known. If OT3-1529 removes the refraction RTT, drop RF1. Effort XS.

### DM1: OT3-1542 part 1, the default material matches desktop's scene root

- **Where:** `openmw/components/shader/shadervisitor.cpp` 683-717 (the `!reqs.mHasMaterial` branch, the
  static shared uniforms). Desktop references: `renderingmanager.cpp` 388-393 and `characterpreview.cpp` 255-260,
  which both set ambient 1, diffuse 1, specular 0/0 with ColorMode OFF.
- **Change:** set the five static values to the scene-root material: ambient (1,1,1,1), diffuse (1,1,1,1),
  specular (0,0,0,0), emission (0,0,0,1), shininess 0. Keep the single shared instances (the comment's
  dedup reasoning still holds). Fix the comment: it says "GL defaults to keep parity", but desktop draws
  these with the root material, not GL's defaults.
  **Scope trap:** a material-less drawable that is *not* under sceneRoot or the character preview root gets
  GL's 0.8/0.2 on desktop. Grep every `ShaderVisitor` user whose root sets no material before changing:
  sky (sky.cpp 422 and skyutil.cpp 290 set their own), ripples (ripplesimulation.cpp 73 sets its own), debug
  draws (bulletdebugdraw 72, actorspaths 27), the GUI and any RTT root such as the map cameras. If one of them
  has material-less shader geometry, give ShaderVisitor a flag (`setDefaultMaterialIsSceneRoot(bool)`, default
  true) and clear it for that root.
- **Rollback:** `?defmat=gl` -> `[Shaders] web default material` = `gl` | `scene` (default `scene`). With
  `gl`, the old 0.8/0.2 statics are used. The setting is read once in the ShaderVisitor constructor.
- **Static test:** assert in `shadervisitor.cpp` that the default diffuse literal is `1.f` and that the
  rollback branch exists.
- **Parity check:** a vanilla scene is not touched (every vanilla geometry NIF has a NiMaterialProperty, pass 71
  scan), so s990's default views must be **bit-identical** base vs `?defmat=gl`. A difference there is a
  finding: it would mean material-less engine geometry is in view. To show the effect, load one mod NIF without
  a NiMaterialProperty (a test asset in `wasm-build/mp-scenarios/assets/`, if the harness can place one; if not,
  skip it). It must be about 25% brighter in sun and match the desktop luminance.
- **Measurement:** none (same uniform count).
- **Risks:** low for vanilla. The ambient going from 0.2 to 1 brightens material-less mod geometry a lot at
  night, which is exactly desktop's look. Effort XS plus the root grep.

### SC1: OT3-1542 part 2, shadow casters follow the texture matrix

- **Where:** `openmw/components/sceneutil/mwshadowtechnique.cpp`, `setupCastingShader` (954-975: the vertex
  shader comes from `getShader("shadowcasting.vert")` with no defines) and the casting stateset setup (1882-1890).
  The shader is `files/shaders/compatibility/shadowcasting.vert` 19-20. The GLES rewrite path is
  `shadermanager.cpp` 891-892 (the `textureMatrixUniforms` define goes to `adjustSourceForGLES`) and 158/217.
- **Change:**
  1. Under `__EMSCRIPTEN__`, build the casting vertex shader as
     `getShader("shadowcasting.vert", {{"textureMatrixUniforms", "0"}})`, so `gl_TextureMatrix[0]` reads
     `osg_TextureMatrix0`.
  2. Add `_shadowCastingStateSet->addUniform(new osg::Uniform("osg_TextureMatrix0", osg::Matrixf()))` (ON,
     **not** OVERRIDE) next to line 1888. Every caster then reads identity unless its own stateset carries
     UVController's per-stateset `osg_TextureMatrix0` (controller.cpp 339-343). A deeper non-OVERRIDE uniform
     beats the inherited one, so the animated caster scrolls. Without this default, an unset mat4 reads zero and
     every alpha-tested caster samples texel (0,0). That is the trap.
  3. The program is also applied OVERRIDE by ShadowsBin per alphaFunc (`_castingPrograms`, 3693): all eight
     programs share the one vertex shader, so step 1 covers them.
- **Rollback:** `?castertexmat=0` -> `[Shadows] web caster texture matrix` (default true). False keeps the
  define-less shader and skips the uniform.
- **Static test:** assert the define and the identity default uniform in `mwshadowtechnique.cpp` under
  `__EMSCRIPTEN__`.
- **Parity check:** vanilla UV-animated alpha-tested casters are rare (pass 71). Do a BSA scan first for
  NiUVController on an alpha-tested (NiAlphaProperty test flag) shape, and only build the check if one exists:
  an s990 still at its location at noon with shadows on, two frames 1 s apart. The shadow must move with
  `?castertexmat=1` and stay still with `=0`. Every other view must be bit-identical base vs `=0`, which proves
  the identity default.
- **Measurement:** one mat4 x vec4 per caster vertex. s989 with `MEASURE_AB_QUERY=castertexmat=0`, shadows on:
  the shadow pass within noise.
- **Risks:** if the GLES rewrite declares `osg_TextureMatrix0` only when the unit is listed (it does for
  permutations, 217), the casting program is the first non-ShaderVisitor program to use it. Check that the
  WebGPU bridge resolves the uniform by name for a program it did not compile through ShaderVisitor. If it does
  not, keep SC1 WebGL2-only and file the bridge gap. Effort S.

### Order and harness

RF1 and DM1 are XS and safe, so they ride the next engine bake. MC1 goes before or together with the OT3-1538
AlphaController rework, so both use the same contract. SC1 waits for the BSA scan; if no vanilla caster is
affected it stays P3 backlog with the spec. Harness items 29-31 are in SESSION-LOG's pending batch.

## Pass 73: review of the merged OT3-1538 code (82dc48752 + 9f5cc2bc3) against the whole-colour rule

**Verdict: no regression. Nothing to change before the bake.**

1. **Both controllers on one node share one stateset and one uniform.** nifloader `handleMaterialControllers`
   (nifloader.cpp ~1061-1085) adds both the AlphaController and the MaterialColorController to the node's one
   `CompositeStateSetUpdater`, whose `setDefaults`/`apply` run every child on the same stateset
   (statesetupdater.cpp 89-99; per update buffer 25-35, per cull visitor 61-71). So AlphaController's per-instance
   `osg_FrontMaterial_diffuse` (controller.cpp 504-505) is the uniform that MaterialColorController's
   `stateset->getUniform` (controller.cpp 611) finds. Both read-modify-write the same cloned `osg::Material` (the
   second `setDefaults` clone replaces the first; both `apply`s fetch it with `getAttribute`) and push the whole Vec4:
   MaterialColorController keeps the material's alpha (controller.cpp 574-578), AlphaController keeps its rgb
   (514-521). Whatever the chain order, the uniform ends each frame as animated rgb + animated alpha. It does not
   hide the animated colour. As a side effect the pair now writes a per-instance uniform, so such a node is already
   immune to F2. A MaterialColorController alone still writes the template's shared uniform (F2, OT3-1540 / MC1
   unchanged).
2. **Retail data: no node has an AlphaController with a *diffuse* MaterialColorController.** A per-block scan of
   all 7320 NIFs in the retail BSAs (controller `target` ref grouped by NiMaterialProperty; target colour from
   `(flags>>4)&3`, nif/controller.cpp 261) finds only two meshes with both on one property: `e\magic_area.nif` and
   `e\magic_area_dst.nif`, each with an **emissive** (3) colour controller plus an alpha controller. Different
   uniforms, no interaction. Their emissive controller writes the template's shared `osg_FrontMaterial_emission`,
   so they fall under F2/MC1 (two area spells overlapping pulse in step). MC1 must cover all four targets, not only
   diffuse, as pass 72's spec already says.
3. **TransparencyUpdater (animation.cpp 453-481).** Its OVERRIDE `osg_FrontMaterial_*` uniforms (diffuse 1,1,1,a;
   ambient 1; emission and specular black) win over every child uniform that is not PROTECTED, so while an actor
   is faded an animated colour on its parts (an enchant glow driven by a MaterialColorController) is flattened.
   Desktop does exactly the same through the OVERRIDE `osg::Material` (the upstream `FIXME: overriding
   diffuse/ambient/emissive colors`, line 458), and the glow texture effect is a separate texture unit that the
   override does not touch. Parity, accepted; no ticket.

No Plane comment on OT3-1538 was needed: (1) is not a regression.

## Pass 75: who depends on the per-instance AlphaController (OT3-1538's blast radius)

Census of all 7320 NIFs in Morrowind/Tribunal/Bloodmoon.bsa (NiAlphaController blocks, cycle from `(flags>>1)&3`):
**51 meshes, 188 controllers (150 clamp, 38 loop).** By folder:

| folder | meshes | examples | time source | did the shared uniform show? |
|---|---|---|---|---|
| `e\` (spell VFX) | 21 | magic_cast_restore, magic_cast_myst, cure_hit, magic_hit_rest, magic_area*, absorb, frost_shield | per effect (`EffectAnimationTime`, reset by `addEffect`) | **yes**: two casters' copies drew at one alpha |
| `r\` (creatures) | 14 | ancestor ghost, dwarven specter, dremora, azura, dagoth_r (+ x variants) | the actor's own animation time | **yes**: every ghost in a tomb faded in step with whichever updated last |
| root (`in_om_shrinefx`, `were_morph*`, `spriggan_summon`) | 8 | | object or effect time | partly (were_morph is per actor) |
| `f\` (activators) | 7 | active_blight_large, active_akhul_steam, bm_forcefield, bm_ice_wall | global frame time | no: every copy is on one clock anyway, as on desktop |
| `w\` | 1 | magic_target_ill | effect time | yes |

So 9f5cc2bc3 matters most for spell VFX between friends (any two casts of one school overlapping) and for repeated
creatures (tombs with several ancestor ghosts, Dagoth Ur's halls). The draft `drafts/s1546-two-fades-one-mesh.mjs`
covers the VFX case on two puppets. A creature form (two ancestor ghosts side by side, phase-offset idle) would be
stronger evidence but needs the peer to place and hold two NPCs: a follow-up, not drafted.

Cast and hit static fade shapes (NiFloatData, quadratic keys) for picking proof meshes: `magic_cast_restore` 1.0 to 0.0
over 0-1.07 s (clamp, the widest one-shot span); `magic_cast_myst` 0 to 0.75 to 0 over 0.6 s; `magic_hit_rest`
0 to 1 (0.2-0.33 s), holds 1 to 1.4 s, to 0 at 1.53 s (a plateau: poor for a proof). One-shot cast VFX last ~1 s, so
two casts 1.5 s apart never overlap and prove nothing; s1546 staggers them 0.5 s.

## Pass 90: texture LOD bias on the web (F5)

`osg::Texture::setLODBias` and `osg::Sampler::setLODBias` reach GL as `GL_TEXTURE_LOD_BIAS`, which is not a WebGL2
pname. Our OSG patch skips it under `__EMSCRIPTEN__` (`deps/src/osg/src/osg/Texture.cpp:2042-2046`);
`Sampler.cpp:223` still calls `glSamplerParameterf(..., GL_TEXTURE_LOD_BIAS)` but nothing in the engine uses
`osg::Sampler`. WebGPU's `SamplerDesc` (`wasm-build/webgpu/scene_logic.hpp:550`) has no bias field at all
(WGPUSamplerDescriptor has none). So **any state-level LOD bias is dropped on both web renderers.**

Every place the engine sets one (grep of `openmw/apps`, `openmw/components`, `openmw/files`, settings and
shaders for `LODBias`, `lod bias`, `mipmap bias`):

| caller | what it does | lost on the web | priority |
|---|---|---|---|
| `components/stereo/multiview.cpp:252` | copies a texture array's bias to the per-eye Texture2D | nothing: stereo/multiview is off on the web, and the source bias is 0 | none |
| upstream !5689 `skyutil.cpp:575-` (not yet in our tree, OT3-1530) | -0.75 on the moon phase and circle textures | the whole fix: moons stay as blurry as today | P2, port as shader bias (spec SB1 in `upstream-rendering-since-fork.md`, pass 90) |

There is no `texture lod bias` / mipmap-bias setting in `settings-default.cfg`, no NIF property maps to one, and no
shader uses a 3-argument `texture()` bias today. So nothing currently shipped loses a bias: F5 is a **trap**, not
a break. Rule for future ports and graphics notes: a bias must be written in the shader (`texture(s, uv, bias)`,
which naga 30.0.1 turns into `textureSampleBias`, verified in pass 90), never as OSG texture/sampler state. A
global "sharper textures" bias (a common desktop tweak) would therefore be a define in the object/terrain shaders,
not a setting on textures; do not file it unless a look check asks for it. Priority P3 (documentation; the only
real loss is !5689, tracked as P2 above).


**Pass 98 (OT3-1538 scope check).** No wearable NIF in the retail BSAs carries a NiAlphaController: 0 of 1698 scanned (all of `meshes\a\`, `b\`, `c\` and every BODY/CLOT/ARMO MODL in the three ESMs); the 51 NIFs that have one are effects, statics and creatures. The AlphaController half of OT3-1538 therefore never changes a body part, clothing or armor, on the inventory doll or the world actor, and web matches desktop for them. Details in `ui-inventory-doll-hidpi-aliasing.md`.
