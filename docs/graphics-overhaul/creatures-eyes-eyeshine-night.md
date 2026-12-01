# Creature eyes at night: painted dots, one glowing exception, no eyeshine (OT3-1065, pass 40)

**Priority: P3** (EY1-EY3). Realism track, character and creature shading, next to `skin-hair-eyes-heads.md` (the
player races' eyes), `particles-lighting-classes-glow-census.md` (self-lit creatures), `materials-pbr-lite.md` and
`lights-mood-negative-darkness-daylight.md`. Notes only. Measured on the retail masters and BSAs (read-only) with
scratch readers that are not in the repo, and on the engine's lighting shader. No run.

Answers the queue's "creature eyes at night".

## What the files hold

All 89 creature models of the three masters were read for shapes whose name or texture says "eye", or whose
material has emission above 0.05:

| creature | eye geometry | material |
|---|---|---|
| guar (`r\guar.nif`, `guar_withpack`, `guar_white`) | a separate shape with its own texture (`TX_Guar_eye`, `_eye2`, `TX_GuarW_eye`) | lit, emission 0 |
| shalk (`r\shalk.nif`) | `L_Eye`, `R_Eye`, 16 triangles each, keyframed | lit, emission 0 |
| scrib (`r\minescrib.nif`) | `eyes_00` | emission 0.06 (a faint warm tint) |
| ash vampires (`r\ashvampire.nif`, the Dagoth brothers) | `Eyes` | lit, emission 0 |
| ice troll (`r\ice troll.nif`) | `ice_troll_eyes 0`, alpha-blended | lit, emission 0 |
| **durzog** (`r\durzog.nif`, `durzog_collar`) | `Hound 9`: 28 triangles at the head, material named `eyes` | **emission 1.0, 0.2, 0.2: red eyes that glow day and night** |
| everyone else (wolves, bears, nix-hounds, kagouti, alit, cliff racers, rats, kwama, daedra, undead ...) | **painted** into the body texture | lit with the body |

(The netch's 0.51 emission and the Heart's are body and effect glows, covered by the census note.)

So on 80 of 89 models the eyes are a few texels of the body texture, lit exactly like the fur or chitin around them.
At night, with the player's torch, a nix-hound or a wolf in the dark has **no visible eyes at all** until its body is
lit, and then the eyes are as dull as the hide. The durzogs (Old Mournhold, 11 placements, plus leveled lists) are
the one place where eyes read in the dark, and they glow in daylight too.

## The shader

`lib/core/lighting_fragment_impl.glsl` `doLighting` sums the sun (`calcDirectionalLighting`) and each point light
(`calcPointLighting`: Lambert diffuse, Blinn-Phong specular from the material's shininess, attenuation). There is no
view-dependent term besides the specular, and the creature materials have no specular map, so an eye is a diffuse
texel.

## What goes wrong for realism

Many animals at night show **eyeshine**: the tapetum lucidum behind the retina reflects light back toward its source.
A light held near the viewer's eyes (a torch, a lantern) makes the animal's eyes flash as two bright points, green,
yellow or red by species, visible far beyond the range at which the body is lit. It is the classic "eyes in the dark"
cue and fits Morrowind's night wilderness and Solstheim's wolves perfectly. It is retro-reflection: strong only when
the light and the viewer are in nearly the same direction from the animal (within about 5-10 degrees).

Even without eyeshine, real eyes are wet and glossy: they carry a small sharp specular highlight from any light,
which is what makes a face "alive". Painted eyes have none.

## Improvements

- **EY1 (P3): an eye mask.** Mark the eye texels per model. Separate eye shapes (guar, shalk, scrib, ash vampires, ice
  troll, durzog) are tagged by shape name in the mesh fix list. Painted eyes get a UV box per texture (for example the
  wolf's `Wolf_Red/WHITE/black.dds`, `HircineWolf.dds`, the bears' `BM_Bear_01-03`, `Nixhound 02`,
  `Creature_LeastKagouti`, the alit and kagouti sheets, `Cliffracer_head_00`): found once by hand in an image editor,
  2 boxes per texture at most. Shader: `eyeMask = inBox(uv, eyeBox0) || inBox(uv, eyeBox1)`, or 1.0 for a tagged shape.
- **EY2 (P3): wet specular.** For eye fragments, add a sharp specular (shininess 256, specular 0.6) from the sun, the
  moons' light and every point light, through the existing `specularIntensity`. A 1-2 pixel glint at normal view
  distances: eyes read as eyes in any light.
- **EY3 (P3): eyeshine.** For eye fragments of the species that have a tapetum (wolves, bears, nix-hounds, durzogs
  and kagouti; the maintainer can extend or trim the list), add for each point light
  `eyeshine += tint * light.diffuse * attenuation_far * pow(max(dot(lightDir, -viewDir), 0), 400)` with
  `attenuation_far` using twice the light's radius (eyeshine reaches further than the light's diffuse reach because
  the reflection is concentrated), and the same term for the moonlight direction at 0.3 strength. Tint per species
  in the fix list: wolves and nix-hounds yellow-green (0.6, 0.9, 0.4), bears and kagouti orange (1.0, 0.6, 0.2),
  durzogs keep their red. The term goes into the emissive sum, so with OT3-1110 (HDR) it can reach above 1 and catch
  the bloom.
  - The player's torch and lantern are point lights at the player's hand: in first person within a few degrees of
    the camera, so the eyes flash when the player faces the animal with a torch, exactly the real effect. In third
    person the angle is larger and the flash weaker, which is also correct.
  - A friend's torch shines in a creature's eyes only for viewers standing near the friend: correct physics, no
    network cost.
- **Durzog by day (P3, maintainer's call).** With EY3 the durzogs' constant emission 1.0 could become eyeshine
  (tint red) plus a faint 0.2 self-glow, so their eyes stop glowing in daylight. Their glow is a Bethesda design
  choice for a daedric-looking hound, so this is optional and off by default.

## Risks

- **Look.** Eyeshine is a new element but a natural one; it changes nothing by day. Keep it small: the term is
  limited to a few eye texels and to near-retro angles. A/B with `?eyeshine=0`.
- **Gameplay:** it helps a player see a creature at night slightly earlier, as in reality. No AI change.
- **Multiplayer:** none: client shading.
- **Browser:** one `inBox` test per creature fragment and one extra term per light inside the existing loop, only in
  the creature shader permutation; creatures are a few hundred thousand pixels at most.
- **Licence:** none: no new assets, just UV boxes we measure ourselves.

## HOW-TO

1. **Fix kinds.** In `components/nif/meshfixes.{hpp,cpp}` add `eyes: {shapes: [names], uvboxes: [[u0,v0,u1,v1], ...],
   tint: [r,g,b], tapetum: true|false}`, read per mesh (the shape list) or per texture (the UV boxes; a new
   `textures:` section in `openmw/files/data/meshfixes/meshfixes.yaml`, keyed by texture path and hash). The loader
   (`components/nifosg/nifloader.cpp`) sets a `@creatureEyes` define and the uniforms `eyeBox0`, `eyeBox1`,
   `eyeTint`, `eyeTapetum` on the shape's state set.
2. **Shader.** In `files/shaders/compatibility/objects.frag`, under `@creatureEyes`, compute `eyeMask` and, after
   `doLighting`, add EY2's specular and EY3's eyeshine. Add a `doEyeshine(viewPos, viewDir, viewNormal)` next to
   `doSpecularLighting` in `lib/core/lighting_fragment_impl.glsl`, looping over the same lights (clustered and
   legacy paths), plus the moonlight direction at night (check whether the directional `sun` uniform carries the night light's
   direction in `apps/openmw/mwrender/sky.cpp` / `renderingmanager.cpp`; if not, pass it as a uniform).
   Mirror it in the WebGPU tree and add the define to `wasm-build/webgpu/permutations.mjs`.
3. **Masks.** Measure the UV boxes for about 20 textures (the wolves', bears', nix-hound's, kagouti's, alit's, cliff
   racer's, rats', and the guar shapes) in an image editor and write them to the yaml. Half a day.
4. **Tests.** `apps/components_tests/nif/testmeshfixes.cpp`: the `eyes:` kind parses and applies by mesh hash and by
   texture hash. A GLSL-level check in the shader permutation test that the define compiles on both renderers.
5. **Prove it** (engine rebake). s1280 poses at 01:00, clear weather, first person with a lit torch: a wolf at 6, 15
   and 30 m on Solstheim (spawned by the scenario), a nix-hound at 10 m in the Ashlands, then the same with the torch
   unequipped. Read: the brightest 4 pixels of the creature's head above 0.8 luminance with the torch and below 0.3
   without; at noon the head unchanged within 2% against today.

**Cost per tier:** negligible on every tier: creatures are few and small on screen; the loop adds one dot product and
one `pow` per light for eye fragments only (the mask test is one compare per fragment of the creature permutation).
Low can skip EY3 (`[Shaders] web eyeshine` off on low, on mid and high). No download. Effort: about 2 days (shader
and fix kind 1 day, masks half a day, scenario half a day). Engine rebake.
