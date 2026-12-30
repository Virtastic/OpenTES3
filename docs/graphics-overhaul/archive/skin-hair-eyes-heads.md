# Skin, hair, eyes and head shape: what the retail heads are, and how to make faces read as alive

Area: characters (realism track R7, OT3-1150). Priority: **P2** (K1 skin scatter from each race's own colour, K2
hair highlight along a computed strand direction), **P3** (K3 an eye glint located by the blink morph, K4 rounder
head silhouettes (measured in pass 9: a 2-4 px change at 2 m, creases kept straight), K5 alpha test for the 24 blended hair shapes). Researched 2026-12-01 (fifth standing agent) from
the engine code and a read-only scan of the three retail BSAs (the walker of `server/tools/scan-meshes.py` and a DDS
decoder, both run from the scratchpad; nothing copied, nothing written to the repo). Refines OT3-1150's how-to,
which assumed hair cards along one UV axis and a fixed warm wrap tint: the data says neither holds.

## What the data holds

All 535 NIFs under `meshes\b\`: 160 heads, 157 hair meshes, 218 other body parts. Every head and hair mesh parsed.

| | heads | hair |
|---|---|---|
| meshes | 160, **one shape each** | 157: 1 shape 34, 2 shapes 100, 3 shapes 20, 4 shapes 3 (a main shell plus an inner cap or pins) |
| size (p50) | 280 vertices, 505 triangles (max 423 / 678) | 177 vertices, 261 triangles (max 754 / 582) |
| skinned | **none** (rigid, follow the Head bone) | none |
| morphs | **all 160** carry a `NiGeomMorpherController` and text keys; 159 have 3 targets (base, jaw, eyelids), 1 has one | none |
| alpha | none | **281 shapes opaque**; 24 blended without alpha test (flags 237: `SRC_ALPHA, INV_SRC_ALPHA`, test off), 1 blended and tested (Helseth's) |
| material | specular 0 on 150; 10 carry a specular colour, which the loader zeroes for every Morrowind NIF (`nifloader.cpp:2854-2858`) | the same |
| textures | 149 distinct: 139 at 256 px and 10 at 128 px, all DXT1 with mips | 110 distinct: 81 at 128 px DXT1, 11 at 128 DXT3, 11 at 256 DXT1, 5 at 64, 2 at 256 DXT3 |

**Smoothness.** Heads weld into smooth shells: of the positions that hold more than one vertex (UV seams, 16 per head
p50), 16% have differing normals (hard edges). The median angle between neighbouring faces is **16.9 degrees** (p90
64.7): the silhouette of a head steps visibly at every edge when it fills a third of the screen. Head size p50 is
10 x 15 x 16 units (about 14 x 21 x 22 cm), so a 256 px head texture is magnified on any close view.

**No eyes as geometry.** No head has an eye shape; the eyes are painted into the head texture. But the third morph
target **is the eyelids**: in 148 of 160 heads target 2 moves 8 to 10 vertices, half on each side of the face, at
eye height (the other 11 have targets 1 and 2 swapped: the 140-vertex jaw is second; one head has no blink). The UV
bounds of those lid vertices give each eye's area in the texture automatically: 137 of 148 heads map each eye to
its own texture area, 11 mirror both eyes onto one; the pair spans 0.17 of the texture's width (p50).

**Skin tones by race** (mean linear albedo of the opaque texels of each race's head textures, shown as sRGB with the
hue and HLS saturation):

| race | heads | mean colour | hue / sat | what it means for scattering |
|---|---|---|---|---|
| Nord | 26 | 214,167,140 | 22 / 0.48 | warm, saturated: classic red-orange scatter |
| Breton | 13 | 199,155,132 | 21 / 0.37 | warm |
| Imperial | 13 | 178,131,111 | 18 / 0.30 | warm |
| Wood Elf | 13 | 169,112,80 | 22 / 0.36 | warm, deeper |
| Redguard | 8 | 97,61,42 | 21 / 0.40 | dark, warm: little light gets in, the tint must not wash it |
| High Elf | 12 | 163,135,72 | 41 / 0.39 | **golden**, not pink |
| Orc | 7 | 130,123,62 | 54 / 0.36 | **olive green** |
| Dark Elf | 23 | 106,110,99 | 79 / **0.05** | **grey**: any fixed warm tint turns Dunmer pink, which breaks the game's look |
| Khajiit | 8 | 148,114,86 | 27 / 0.27 | fur, not skin |
| Argonian | 6 | 171,151,124 | 35 / 0.22 | scales, not skin |

**Hair strand direction.** On the 110 hair textures a structure tensor per 16 px tile (gradient of luminance) finds
painted strands (median coherence 0.51), but they do not follow a texture axis: only **21** textures have half their
tiles' strands within 30 degrees of V, **7** of U, and **82 neither** (strands drawn at angles across the UV
islands). A Kajiya-Kay highlight that takes the strand direction from one UV axis, as OT3-1150's how-to says, would
run across the strands on three quarters of the hair in the game.

**Blended hair.** The 24 blended shapes are the Argonian frills (DXT3, 19-51% of texels cut), Khajiit manes and
the feathered Dunmer styles (`b_n_dark elf_f_hair_08`, `_m_hair_09`, `_m_hair_16`). They are sorted per drawable but
not inside a mesh, have no alpha test, and write depth: their own back faces can hide or show through themselves
depending on triangle order, and with no AA their edges alias (OT3-1068). The mesh fix list's existing `alpha: test`
kind (`components/nif/meshfixes.cpp:259`) covers them; none is listed today.

## What the engine does (code read)

- Heads and hair are parts attached by `NpcAnimation::addOrReplaceIndividualPart` (`apps/openmw/mwrender/npcanimation.cpp:787`)
  through `insertBoundedPart` (`:715`), the hair with the `hair` bone filter (`:820`). The race and its `Beast`
  flag are known there (`:516`).
- Lighting is the same per-pixel Blinn-Phong as for any object (`force per pixel lighting = true`, `play/index.html:3214`):
  `lambert()` is `max(dot(N, L), 0)` (`files/shaders/lib/light/util.glsl:18`), so the terminator is a hard line
  across the face, and the specular term is zero for every Morrowind NIF.
- The head morph runs on the CPU (`components/sceneutil/morphgeometry.cpp`, positions only: normals are not
  morphed), once per frame in which a weight is non-zero (talking, blinking).

## Improvements

### K1 (P2): skin scatter in each race's own colour

Wrap lighting for skin: the diffuse term `(dot(N,L) + w) / (1 + w)` lets light reach past the terminator, and the
part that wraps (wrapped minus plain Lambert) is tinted by the **albedo's own chroma, squared**: light that scatters
under the skin picks up the surface colour at each bounce, so the scatter colour is `c^2 / lum(c^2)` of the texel.
On a Nord that is red-orange; on a Dark Elf it is grey (sat 0.05 squared stays near neutral); on an Orc olive; on a
High Elf gold. No colour is invented, so each race keeps its palette.

Per class, chosen at part insertion: human and mer skin `w = 0.35`, scatter on; Redguard the same (the scatter is
proportional to the albedo, so dark skin stays dark); Khajiit fur `w = 0.5`, scatter neutral, plus a soft rim
(`(1 - dot(N,V))^3 x 0.15` of the ambient, the fuzz of fur); Argonian scales `w = 0.15`, no scatter. Body skin parts
(`ESM::BodyPart::MT_Skin`, hands, chest, bare limbs) get the same class as the head.

**Look:** the hard terminator across faces and bare arms softens, cheeks and ears glow faintly against a lamp; at a
distance nothing changes. **Cost:** a few ALU per light on character pixels only. **Risk:** too much wrap reads as
waxy: keep `w` at or below 0.35 and judge on Dark Elves first (the most common faces).

### K2 (P2): a hair highlight along a computed strand direction

A two-lobe Kajiya-Kay highlight (primary, shifted toward the tip, in the light's colour; secondary, wider, tinted
by the hair albedo), weak (0.15-0.25 of the light), on the hair part only. The strand direction is **computed, not
read from UVs**:

1. Default, no data: the "crown" tangent. In the part's object space, `T = normalize(P - crown)` projected onto the
   surface plane, where `crown` is the top centre of the part's bound (computed once when the part is inserted).
   Strands of Morrowind's helmet-like hair shells run from the crown down and back, which this matches; the inner
   caps get the same.
2. Later, if the crown tangent looks wrong on braids and manes: a **generated flow map** per hair texture (the
   structure tensor per texel, smoothed, stored as RG8: 128 px = 32 KB, 110 textures 3.5 MB of GPU memory), built
   from the player's own textures at load by the same generator as OT3-1157's normals (`normals-generated-quality.md`).

The painted highlights in the textures stay (they are Morrowind's art); the computed one only moves with the light.
**Cost:** a few ALU per light on hair pixels; with the flow map 32 KB per hair style on screen. **Risk:** a highlight
on aliased edges sparkles: after OT3-1068 (AA).

### K3 (P3): an eye glint found by the blink morph

At part insertion, read the head's eyelid target (the morph target that moves fewer than 20 vertices with half on
each side, at the upper half of the head; 159 of 160 heads have one), and from those vertices' UVs build one UV
ellipse per eye (centre = mean UV of that side's lid vertices, radii = 0.6 x half the extent). Pass both as a
`vec4[2]` uniform on the head part. In the shader, on head parts only, add a tight specular lobe (shininess 200,
strength 0.6, from the sun or the strongest point light) inside the ellipses, faded out by the blink weight (the
morph controller's current weight, as a uniform) so a closing lid does not glint. One bright point in each eye is
the single cheapest thing that makes a painted face look alive. **Cost:** one ellipse test per head pixel.
**Risk:** a painted eye that is not where the lid ring is (the 11 swapped heads are handled; the one head without a
blink gets no glint).

### K4 (P3): rounder heads without new art (PN triangles at load)

One level of curved point-normal (PN) triangle refinement of the head and hair shells when the part is loaded:
every original vertex stays exactly where it is (the face keeps its identity), edges bulge along the vertex normals,
and the 17-degree facets become about 8. 505 triangles become 2020 and 280 vertices about 1040. Heads are rigid (no
CPU skinning cost added); the morph offsets are refined with the plain linear (midpoint) rule, which is exact at
weight 0. Hard-edged seams (16% of split positions) use the averaged normal for the geometry so no crack opens, and
the control-point displacement is clamped to 0.15 of the edge length (ear tips and the nose ridge must not swell).
**Cost:** GPU: 4x the triangles of heads (50 NPCs on screen: +75,000 triangles, negligible); CPU: the morph over
1040 instead of 280 vertices while a head talks or blinks; memory about 60 KB per loaded head model (cached per
model, not per NPC). **Risk:** this changes faces' silhouettes, which is the art: a maintainer call on an A/B pair.

**Measured on real data (2026-12-01, sixth standing agent).** One level of PN refinement only adds a vertex at each
edge's midpoint, and there the patch reduces to a per-edge offset `d = -((P2-P1).N1 N1 + (P1-P2).N2 N2) / 8` (the
centre control point plays no part), so every head and hair shell in the BSAs was measured exactly without a renderer
(a scratch NIF reader; all 306 head and hair NIFs parse, 160 head shapes, 302 hair shapes; the face is toward -y,
confirmed by the blink morph's eye vertices sitting at the low-y end on 148 of 160 heads):

| | heads (160) | hair (302 shapes) |
|---|---|---|
| largest midpoint displacement per mesh | p50 0.35 u, p90 0.51, max 0.85 (Argonian and Khajiit snouts) | p50 0.38 u, p90 1.02, max 1.39 (`b_n_redguard_f_hair_01`) |
| typical edge (median of each mesh's medians) | 0.06 u (about 1 mm) | 0.10 u |
| head size (largest bounding extent) | 14.9-21.0 u, p50 15.7 (about 22 cm) | |
| edges where the 0.15 clamp engages | 126-310 per head (a third of all edges); 15,531 of them at the nose, brow and lips, 992 at the ears | 0-372 per shape |
| unclamped largest displacement | p50 0.41 u, max 0.85 | |
| edge tilt from the vertex's tangent plane | 22% under 10 deg, 41% 10-20, 20% 20-30, 18% over 30 | |
| two-sided shells (same position, opposite normals) | none | **100 of 302** (up to 72 such positions, the Argonian frills) |
| mostly open cards (over 20% boundary edges) | none | 37 |

What it changes:

- **The visible gain is small and only up close.** Shading is already per pixel, so the facets show only on the
  silhouette, and the silhouette moves by at most 0.35-0.85 u (5 to 12 mm). At 1080p and a 60-degree field of view a
  head 2 m away is about 100 px tall, so the largest change is about 2-4 px; at 5 m about 1 px. Hair moves more (up to
  1.4 u, mostly at the crown and over the ears), and the third-person camera sits about 1.5 m behind the player's own
  hair, which is where K4 would show most.
- **The 0.15 clamp is not a rare guard but a rule on a third of the edges**, mostly the designed creases (nostrils,
  lips, eyelids, brow). It only trims the largest displacement by about 15%, so the clamp is not what protects the
  face; keeping creases straight is. Better rule: **edges tilted more than 30 degrees from either end's tangent plane
  (18% of head edges) stay straight** (midpoint = the linear midpoint), everything else uses the unclamped PN
  midpoint. The lips, eyelids and nostrils keep their shape exactly.
- **Hair needs a two-sided rule.** On the 100 shells modelled back to back, averaging normals across a position
  would cancel to zero. Weld normals only among a position's vertices whose normals agree (dot above 0.5), and refine
  each side with its own normal; boundary edges of the 37 open cards stay straight (no curling card edges).
- **Refine only near the camera.** Since nothing changes past about 5 m, the refined copy is used only for heads and
  hair within 4 m (an LOD switch on the part), which also removes most of the CPU cost of morphing 1040 vertices: only
  the few NPCs a player stands next to pay it.

### K5 (P3): alpha test for the 24 blended hair shapes

**January, off, `?cleanhair=1` (OT3-1190, branch `ot3-jan-next`, no picture yet).** Each of the
16 models has one entry in the mesh fix list, `{alpha: test, blend: keep, threshold: N, switch: hair}`. A clear strip of one frill or lock writes depth and so cuts a
piece out of the hair drawn after it; the test leaves the strip out. The fix list could only swap blending for a test, so `blend: keep` is new: the hair ends up as the original's own tested hair (Helseth's) is, flags
0x12ED, and both renderers have shaders for that. `switch: hair` is `[Models] mesh fix hair`, off, because the original
draws the holes too. Not cured: hair behind a half-clear texel above the threshold is still hidden by it. Pictures:
s2005, `S2005_LOOKS=cleanhair`, all 16 on one's own head from before and from behind (test hook `cam:round:`).

Counted over the retail files (25 December; 158 hair files, 24 blended shapes in the 16): how much of what is seen of a
shape the test takes away, by its area. Threshold 128, but 96 for the feathers of Dark Elf f 08 and 64 for the tassels of
Khajiit f 01, whose soft edges grow fast in the smaller textures (a blended shape gets no help there: the engine lifts the
alpha of smaller textures only for a test without blending).

| shape | clear part | lost close by | lost in the third smaller texture (16 texels wide) |
|---|---|---|---|
| Khajiit f 01, tassels (64) | 50 % | 1.3 % (2.5 at 128) | 6.0 % (29 at 128) |
| Dark Elf f 08, feathers (96) | 36 % | 2.7 % (3.7 at 128) | 6.2 % (12.5 at 128) |
| Argonian f 04 | 24 % | 1.9 % | 7.4 % |
| Argonian f 02, m 01, m 04, the three cards of f 03 | 21 to 40 % | 1.0 % or less | 7.0 % or less |
| Argonian f 05, m 03, the shell of f 03, Khajiit f 03, m 01, Dark Elf m 09 | 2.5 to 5 % | 1.1 % or less | 3.5 % or less |
| Khajiit m 03 | 0.2 % | 0.1 % | 0.1 % |
| Dark Elf m 16, Khajiit f 04, f 05 | none | nothing | nothing |

So the switch cannot change Dark Elf m 16 and Khajiit f 04 and f 05 (figures 9, 12 and 13 of the pictures): they must be
alike on both sides. They are in the list because they are of the same kind.

The proposal of 1 December, as it was:

Mesh fix list entries `alpha: test` (threshold 128) for the 16 meshes above (blend kept, so the cut edge stays
soft once the AA pass is in). Stops the frills and manes showing their own back faces through themselves.
**Cost:** none. **Risk:** thin feathers (`dark elf_f_hair10`, 4% cut) may lose wisps: threshold 96 for that one.

**Not proposed:** separate eye geometry, new head textures, true subsurface scattering (screen-space SSS needs a
separate diffuse buffer and a blur pass per frame: out of budget for faces that are rarely large on screen).

## How-to

Order: K5 (data only) any time; K1 and K2 together (one shader permutation, one WG5 regeneration) after OT3-1068 and
OT3-1104; K3 with K1; K4 last, behind its own switch.

### H1: tagging the parts (K1, K2, K3)

File `apps/openmw/mwrender/npcanimation.cpp`, in `addOrReplaceIndividualPart` after `insertBoundedPart` (`:821`):

1. Find the part's class: `PRT_Hair` -> hair; `PRT_Head` and parts from race body records (`MT_Skin`, the
   `getBodyParts` list at `:1186`) -> skin; beast races (`race->mData.mFlags & ESM::Race::Beast`) -> `fur`
   (Khajiit) or `scales` (Argonian, by race id). Clothing and armour parts: none.
2. Use the user-value pattern of `simpleLighting` (`components/shader/shadervisitor.cpp:774-785`):
   `node->setUserValue("charShading", int)` (1 skin, 2 fur, 3 scales, 4 hair), read in the visitor into `defineMap["charShading"]`, then
   `mResourceSystem->getSceneManager()->recreateShaders(node)` as `sky.cpp:473-475` does.
3. Uniforms on the part's state set: `charWrap` (float), `hairCrown` (vec3, object space, from
   `node->getBound()` at insertion: centre x/y, top z), `eyeRects` (vec4[2], K3), `eyeOpen` (float, K3: updated
   from `mHeadAnimationTime` each frame, 1 - blink weight).

### H2: the shader (K1, K2, K3)

Files `files/shaders/lib/light/util.glsl` (and the `fsroot/resources/shaders/lib/light/util.glsl` copy),
`files/shaders/compatibility/objects.frag`, `objects.vert`.

1. `util.glsl`: under `#if @charShading`, a file-scope `vec3 charScatter;` and a `charLambert(N, L)` that returns
   `max(dot(N,L), 0)` and adds `(clamp((dot(N,L) + charWrap) / (1 + charWrap), 0, 1) - max(dot(N,L), 0)) x light
   diffuse x attenuation` to `charScatter`; `calcDirectionalLighting` and `calcPointLighting` call it in place of
   `lambert` when the define is on. Under `@charShading == 4` the specular call becomes the Kajiya-Kay pair with
   `T` from a varying.
2. `objects.vert`: under `@charShading == 4`, `passHairT = normalize(gl_NormalMatrix x (osg_Vertex.xyz - hairCrown))`.
   `objects.frag`: project `T` onto the plane of `viewNormal`; after `doLighting`, for classes 1 and 3
   `lighting += charScatter x scatterTint(diffuseColor.rgb)` with `scatterTint(c) = (c x c) / max(dot(c x c,
   vec3(0.2126, 0.7152, 0.0722)), 0.02)` clamped to 2 (class 3 neutral: `vec3(1)` times 0.5); class 2 adds the rim
   term to the ambient. K3: inside `eyeRects` add `pow(NdotH, 200) x 0.6 x eyeOpen x sunSpecular` to `specular`.
3. WebGPU: add `charShading` 0-4 to the objects permutations in `wasm-build/webgpu/permutations.mjs`, then
   `bash wasm-build/webgpu/fetch-shader-tools.sh && node wasm-build/webgpu/permutations.mjs && node wasm-build/webgpu/wgsl-bake.mjs`;
   `server/test/webgpu-wgsl.test.ts`.
4. Settings: `[Shaders] web character shading` (`components/settings/categories/shaders.hpp`, default 0 in
   `files/settings-default.cfg`); page TIER table (`play/index.html:2982`) low 0, mid 1 (K1), high 2 (K1 + K2 + K3);
   `?charshade=N` overrides (the A/B switch, `wasm-build/look-ab.mjs` `SETTING_OF`, pinned by `server/test/lookab.test.ts`).

### H3: K4 PN refinement

New `components/sceneutil/pnrefine.hpp/.cpp`: `osg::ref_ptr<osg::Geometry> refinePN(const osg::Geometry&, float
creaseDeg = 30)` (one level: per edge the midpoint `(P1 + P2) / 2 - ((P2-P1).N1 N1 + (P1-P2).N2 N2) / 8`, or the
straight midpoint when either end's tilt exceeds `creaseDeg` or the edge is a boundary edge; normals at the new
vertex quadratic (the PN normal rule); UVs and colours linear; geometry normals welded per position only among
vertices whose normals agree, dot above 0.5, so two-sided hair keeps two sides), and the same for
`SceneUtil::MorphGeometry` (refine the base with PN, each target's offsets linearly). Applied in
`NpcAnimation::insertBoundedPart` for head and hair parts when `[Shaders] web head refine` is 1, on a copy cached in
the scene manager per model path (so 50 NPCs sharing a head refine it once), and switched in only within 4 m of the
camera (an `osg::LOD` with the original beyond). gtest in `apps/components_tests/sceneutil/`: original vertices
unchanged, the triangle count x4, no open edge added on a closed test shell, a back-to-back quad pair refines without
a zero normal, a 45-degree crease edge stays straight. The measured table above is the acceptance reference: on the
retail heads the largest displacement must come out at 0.28-0.85 u (a host tool over the player's own BSAs, run once
by hand, not in CI). Off by default; `?headrefine=1`.

### H4: K5 data

`openmw/files/data/meshfixes/meshfixes.yaml`, hand-fix block: one entry per mesh (`b_n_argonian_f_hair02` to `05`,
`b_n_argonian_m_hair01`, `03`, `04`, `b_n_dark elf_f_hair_08`, `b_n_dark elf_m_hair_09`, `_16`,
`b_n_khajiit_f_hair01`, `03`, `04`, `05`, `b_n_khajiit_m_hair01`, `03`) with `fixes: [{ alpha: test, threshold: 128 }]`
(96 for `b_n_dark elf_f_hair_08`); the hash line as the neighbours carry it. `server/test/meshcost.test.ts` and the
mesh-fix gtests (`apps/components_tests`) still pass; engine rebake (the list is baked into `openmw.data`).

### Test

- Lua and unit: the gtests above; `server/test/webgpu-wgsl.test.ts` for the permutations.
- Frames: an s990 look ticket (`MEASURE_ON=1 MEASURE_LOOK_TICKETS=<id> SCENARIOS="s990"`) with three poses, each
  `?charshade=0` against the tier default: a Dark Elf and a Nord face at 1.5 m in daylight with the sun to the side
  (the terminator), the same at night beside a lamp (the scatter and the eye glint), and an Argonian and a Khajiit
  (the classes). Pass: Dunmer skin's mean hue in the face crop moves by less than 5 degrees (the palette holds); the
  terminator band's luminance gradient halves; one glint per open eye in the lamp pose. s989 `HARNESS_RENDERER=both`
  for parity and frame cost; s742 for memory with K4.

**Cost per tier:** low: nothing. Mid: K1 (a few ALU per light on character pixels; under 0.05 ms with 20 NPCs on
screen at 1080p). High: K1 + K2 + K3 (under 0.1 ms); K4 only after its A/B and only within 4 m of the camera (CPU
about 10 us per talking head per frame for the few heads that close, a few thousand extra triangles, 60 KB per
refined head model; the earlier +75,000 triangles at 50 NPCs no longer applies with the distance switch). K5 costs nothing on any tier. Download 0 (everything is
computed from the player's own data). **Needs:** engine rebake and WG5 for K1-K4; K5 rebake only; no peer rebuild.
