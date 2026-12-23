# Every camera that is not the player's eye (pass 326)

> **Rebuild (pass 328): easier, step 2.** Every view then has a list and settings of its own. The rule here should be kept: a look reaches a side view only when that view asks for it. The second frame block must be filled per view for that.

OT3-1065, notes only, 2026-12-22, code of `ot3-fan-hf15scen` at 21:00 UTC. **Everything here is read in the code; nothing was
seen in a picture** unless it says so. It replaces section 4 of [`pictures-2026-12-22.md`](pictures-2026-12-22.md).

**Why this is one class.** A look is switched on by a number at the root of the scene. Every camera below the root gets that
number too, unless the camera says no. That made the map white and the figure in the inventory dark.

## The cameras

Places are in `openmw/apps/openmw/mwrender/` unless they name a folder.

| camera | code | what reaches it and should not | who sees it | state |
|---|---|---|---|---|
| **map**, and the world map made from it | `localmap.cpp`, about line 921 | haze, dull sun of the weather, wet ground, the sky's shine | everybody outdoors | **landed** `ea65d1ec8` (OT3-2521), waits for a bake; `mapcamera.test.ts` guards it |
| **figure in the inventory**, and at character creation | `characterpreview.cpp` | haze, wetness, fog | everybody in bad weather | **landed** `255912d8a` (OT3-2527), waits for a bake |
| the same | the same; the numbers come from `renderingmanager.cpp` `updatePbrLite` | **new:** the shine of the sky outside (`pbrEnvSky`, `pbrEnvHorizon`, `pbrEnvGround`). The same cuirass is brighter at noon than at midnight | high only, on metal | **landed** `144bc0c5b` (OT3-2527), waits for a bake. By the shader's formula, noon against night: steel about 16 levels of 255, silver about twice that, Dwemer gear up to about 50 |
| **water, looking down** (refraction) | `water.cpp`, `Refraction::setDefaults` | fog and haze twice: here, and again with the surface | over long shallow water, in mist | open: OT3-1541. Draft `ot3-1541-water-bottom-one-fog.diff` (pass 337), tested on the current branch. Pictures of fog and ash over the sea fit it but do not prove it: [`low-against-the-original.md`](low-against-the-original.md) |
| the same, and **the main view while diving** | `lib/light/pbrlite.glsl` `pbrWetness`; `updatePbrLite` | **new:** rain wets the seabed: 25% darker, shining at flat angles. And while diving, metal reflects the day sky | rain on mid and high; the sky on high only | OT3-2556, **landed**: the picture through the surface has its own dry state, and while diving nothing is wet and the sky is the colour of the fog (so land above looks dry from down there); rebake, not seen in the game. The new wet ground (OT3-1250, off, after Christmas) keeps the seabed dry when it is on |
| **water, looking up** (mirror) | `water.cpp`, `Reflection::setDefaults` | not its own, closer fog, so things can pop in at its limit | nobody: every tier mirrors only the sky | OT3-2417, the same draft; before the mirror is judged |
| **small sky picture** | `sky.cpp`, `SkyRTT` | nothing. The star field reaches it, and belongs there | - | fine |
| **shadow maps** | `components/sceneutil/mwshadowtechnique.cpp`, `shadowcasting.vert/.frag` | nothing. Trees sway in it with the same function as in the picture | - | fine. A half-chameleoned body keeps its full shadow: `actors-translucency-invisibility-chameleon-ghosts.md`, D3 |
| **rain shelter map** | `precipitationocclusion.cpp` | nothing: depth only, with its own shader | - | fine |
| **far-ground pictures**, copy of the world map | `components/terrain`, `globalmap.cpp` | nothing: flat pictures without light | - | fine |

## Checked, and no problem

- **Soft particles** in the water's picture: the camera sets its own picture size, and the depth it reads is the seabed's.
- **Heat shimmer:** it returns at once unless the main picture is being drawn.
- **Sun's disc:** it is not in the mirror's mask.
- **Shadows on the map and the figure:** switched off there.
- **Lamps' cap by day:** it does not act on the map. **Grass** is not in the map's mask.
- **Bright bottoms:** the water's picture holds 8 bits a colour while the scene is a float picture, so a very bright bottom can lose detail. Small.

**Not checked:** WebGPU's own handling of these numbers beyond what the tests cover.

## The rule for the next look

A new number at the root of the scene needs four answers: map, figure, water looking down, water looking up. For the map,
a test reads every number the engine's root gives and fails when one is forgotten (`mapcamera.test.ts`). The figure's test (`previewuniforms.test.ts`) knows only the
numbers somebody wrote into it, which is how the sky's shine was missed. **The two water cameras have none; a draft exists (below).** On the web an `osg::Fog` does nothing in either
renderer; the shaders read `osg_Fog_*`.

## The test for the water cameras and the figure (pass 327)

Draft `sidecameras-guard.diff`: a new `server/test/sidecameras.test.ts`, no engine code, so no picture changes. 4 of 4 pass on the
integration branch at 22:10 UTC. It reads every number the root hands down and asks of each camera (water down, water up, figure) one of three answers:

1. the camera sets it itself, or
2. it stands in a list with the reason it does no harm there, or
3. it stands in the list of known, open faults with its ticket. The test also fails when such a fault is fixed and the line stays.

**What it adds to the map's test:** a number set on the *scene* root lies **below** the two water cameras and wins over theirs. A camera that
sets one of those without `OVERRIDE` sets it for nothing, and the test says so. On an earlier branch head, before today's fixes, it failed 5 of 5
and named only faults already known.

**What can be forgotten next time:** any new number at either root. These arrived with today's looks: `selfGrain`, `layerGrain`, `layerPuddle`,
`ghostLook`, `wetCoverMap`, `wetState`. The map's test failed on three branches because of them; by reading, none harms the map, they were only missing in its list.

**Still open faults it lists:** fog and haze twice through the water (OT3-1541), and the mirror's own fog (OT3-2417). `ot3-1541-water-bottom-one-fog.diff` holds the test
and fixes both: with it 5 of 5 pass, `pbrlite` 10 of 10, and `water.cpp` compiles in all six modes. It needs a rebake and one picture pair in mist.
