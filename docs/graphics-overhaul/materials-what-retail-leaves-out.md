# What the original's meshes leave out, and what we fill in

OT3-1065 lane gfxlight, 2026-12-22. After the white material (OT3-1542): every other value the engine
would have taken from somewhere above and one of our paths may fill in itself. Counts are over the 33,452
drawn shapes of the three retail archives (`server/tools/mesh-cost.mjs` reads them); the paths are read
from the source, not measured on a GPU.

A missing value is filled in at four places: the NIF loader (a material equal to the scene's white one is
not attached), `ShaderVisitor` (runs on the model before it hangs in the scene, and on the web writes
`osg_FrontMaterial_*`, because WebGL2 has no fixed-function material), the shadow casters' shared state
(`shadowcasteruniforms.hpp`), and the inventory figure's own scene (`characterpreview.cpp`).

| Value | Left out by retail | The engine means | World, web | Shadow casters | Inventory figure | Verdict |
|---|---|---|---|---|---|---|
| Ambient, diffuse | plain white material, no vertex colours: 99% of body parts, 89% of creatures, 87% of clothes | white, from the scene root | white since OT3-1542 (was GL's 0.2 / 0.8) | GL's 0.2 / 0.8, only the alpha of 1 is read | white | fixed |
| Emission | 98.7% are black | black | black, alpha 1 | same | same | right |
| Emission strength `emissiveMult` | always (a later game's field) | 1, scene root | 1, scene root | not read | 1 | right |
| Specular colour | 29% have one, 8 shapes switch it on | black: Morrowind draws no specular | black; alpha 1 where the root has 0, never read | not read | black | right |
| Specular strength `specStrength` | always | 1, scene root | 1, scene root | not read | **nothing**: the last draw's | fixed, OT3-2450 |
| Shininess | 28% have one | 0 | 0 | not read | 0 | right |
| Vertex colour mode | 90% have no property: 58% with vertex colours, 32% without | with colours: ambient and diffuse; without: off | the same | 0 for opaque casters (alpha of 1), the object's own when see-through | the same | right |
| Vertex colours themselves | the shapes above without them | never read, the mode is off | attribute reads 0, 0, 0, 1 on WebGPU; not read with the mode off | the same | the same | right while the loader turns the mode off (it does, `hasVertexColors`) |
| Alpha | 98.5% are 1 | 1 | 1 | 1 | 1 | right |
| Alpha test | 88% have no alpha property | every pixel passes | the shader leaves the test out | the opaque casters pass, a leaf keeps its own test and threshold | the same | right |
| Texture matrix | all but animated ones | identity | identity, and `osg_TextureMatrixN` where one is set (OT3-924) | the same | the same | right |
| Skin share `skinAmount` | not the original's | 0, scene root | 0, scene root | not read | **nothing**: cloth drawn after skin kept the skin's | fixed, OT3-2450 |
| The weather's direct sun `sunDirectness` | not the original's | the weather's | the weather's | not read | **the weather's**: under Overcast, Rain, Ash and Blizzard the figure's front kept about 0.375 of its light | fixed, OT3-2450 |
| Lamps' daylight cap `webDayCap` | not the original's | 0 or 1 by cell | by cell | not read | by cell; no lamp there, so no effect | set to 0, OT3-2450 |

Still taken from the world by the inventory figure, left alone: the sky a shiny surface mirrors (`pbrState`,
high tier), so polished armour in the inventory mirrors the weather outside. That is a matter of taste.

`TransparencyUpdater` (chameleon, invisibility, ghosts) replaces the whole material by a white one of its own
with the alpha, as upstream does, and has mirrored it to the web's values since OT3-1538. Terrain and far land
carry a material of their own; groundcover reads nothing of a material but the shininess.

A model that is drawn anywhere but under the world's scene root or the inventory figure needs the same list:
`server/test/previewuniforms.test.ts` compares the two and fails when the scene root is given a value the
figure is not.
