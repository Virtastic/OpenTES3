# Light through windows: the first two towns (OT3-2476)

> **Copied from the branch `ot3-fan-b6-windows` (`cc03bb2de`) by pass 347, so that the top 10 can be read in one place. A first version is in code there, off, never seen in the game.** Files and switches named below exist only on that branch, unless they are in this one as well. If the branch is merged, its version of this note wins.

2026-12-22, step 11 of [`roadmap-after-christmas.md`](roadmap-after-christmas.md), ordered by the maintainer. **In code, off everywhere, not run in a browser yet.** `?winbeam=1` turns it on
for one boot, `[fx] off winbeam` keeps it off. It covers the houses of Seyda Neen and Pelagiad only; the rest waits for a yes to the look.

## What a player gets

By day, a soft patch of light on the floor and a faint beam in the air where the sun stands before a window; the panes are a little brighter. Windows the sun does not
reach give a weak, cool light. In rain and under cloud there is only that, fainter. At night there is nothing. People and furniture that stand in the beam are lit by it. Candles, lamps, walls
and the brightness of the room do not change.

## Which rooms have windows

`server/tools/window-beams.mjs` reads the meshes: a pane is a patch of a window texture, its front is the room's side, and what the frame covers is cut off. It then
looks at every room. The nine textures were found by looking; everything else is measured.

| of 1,328 interiors | rooms |
|---|---|
| have a window (the older note said 68) | 220 |
| daylight can reach | 170 |
| under a canton's roof: Vivec and Molag Mar, never lit | 37 |
| every window looks into the house itself | 6 |
| no way out to the open air | 2 |
| under the open sky already (Mournhold's courts) | 5 |
| **in this version**: 12 in Pelagiad, 7 in Seyda Neen, 16 meshes | **19** |

What the eye found: **the small houses have closed plank shutters, not glass.** 14 of the 19 rooms are like that, all seven in Seyda Neen among them. Leaded panes are in five rooms of Pelagiad: the inn, the two shops and two houses. Behind a shutter the light comes in
thin lines between the boards, and it is hardly seen. The four reed shacks of Seyda Neen are left out: woven walls glow all over, which is another look.

## How it works

- **The light** (`sceneutil/windowbeam.hpp`): the sun's disc at the hour, turned by the room's north marker, and the weather's own sun and sky colours. The region outside is read on the side; the
  room's own light is not touched.
- **The beam** (`shaders/lib/light/windowbeam.glsl`): one slanted box a window, drawn twice after the solid things. Nothing searches the picture for bright pixels, which is what failed before
  (row 47). The box is cut at the depth of the scene and at the floor it falls on, so nothing shows in the cellar below.
- **The engine** (`mwrender/windowbeams.cpp`): reads `windows/windowbeams.yaml` once and five short rays a window when one walks in or the sun has moved three degrees. By night nothing is drawn.
- **Limits:** a table does not throw a shadow inside the beam, and the lattice does not show in the patch.

## Cost (computed, not measured)

Two draws a window in view, one shader with two variants. In the inn's upper room three windows are in view and their boxes cover 0.77 of the picture together, so 1.5 pictures of about 300 simple operations a pixel: near
1 billion operations a frame at 1080p, a few tenths of a millisecond on a middle graphics card. Standing in a beam costs one picture more a window. WebGPU also makes its copy of the depth in these rooms
if smoke did not ask for it already. Meant for mid and high without integrated graphics; **low has none**. s2005 measures it.

## To see it

`S2005_LOOKS=winbeam` runs s2005 with two boots on either renderer: the inn at 08:00, 13:00, 15:00 in rain and 22:00, and Fargoth's shuttered house at 08:00. It needs an engine bake with this branch
**and** the shader bake before it (`node wasm-build/webgpu/permutations.mjs`, then `node wasm-build/webgpu/wgsl-bake.mjs`). Until then there are pictures from a small renderer on the host, which runs the real shader file and the real light
on the retail rooms, but not the engine's own lighting.

## Next, only after a yes

The other families with their panes already known to the tool: Hlaalu, Redoran and Velothi (amber glass), Caldera and the other Imperial inns, Mournhold, the strongholds, Raven Rock, Skaal. Each needs its look
checked, not new code.
