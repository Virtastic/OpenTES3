# Windows that glow at night (OT3-1245): the rules, and the glow as a material flag

> **Copied from the branch `ot3-fan-b6-nightwindows` (`6decbd025`) by pass 347, so that the top 10 can be read in one place. Rules, list of windows and tests are written; no renderer draws it yet.** Files and switches named below exist only on that branch, unless they are in this one as well. If the branch is merged, its version of this note wins.

2026-12-22. **No renderer draws this yet.** The maintainer ordered the WebGPU engine rebuild (`docs/webgpu-engine/PLAN.md`), so nothing goes into today's shaders.
Done here: which windows shine, when, how it looks on host pictures, and what the new material table needs for it.

## What a player would get

After dark the panes of lived-in houses are lit warmly from inside. Lamps come on one by one from about 18:15 to 20:00; homes go dark between 21:30 and 00:20, inns, guilds,
temples and manors between midnight and about 03:20. Ruins and empty houses stay dark. Everybody sees the same windows lit at the same hour. No light falls on the ground.

## Which windows (counted by `server/tools/window-glow.mjs` from the retail files)

| 382 street windows | |
|---|---|
| shine | 247 |
| the old Dunmer strongholds (Hlormaren, Marandus, Falasmaryon, Kogoruhn, Andasreth, Falensarano): ruins | 89 |
| back rooms of big houses, never used | 20 |
| no house within reach | 15 |
| nobody lives there: Morvayn Manor, the Vacant Manor, the abandoned shack, Ald Redaynia, one storage shack | 11 |

Lit at 18:30, 20:30, 22:30, 00:30, 02:30, 03:30: 17, 247, 200, 87, 10, 0.

- **The ticket had this wrong:** it gave the 89 `ex_stronghold_window00` to the Imperial forts and wanted 30% of them lit. They are ruins.
- **Closed plank shutters stay dark** (97 of them), so of Seyda Neen only the Census office and the four reed shacks shine.
- The three windows of Rethan Manor stand only when the quest has built them. The engine draws only what stands.

## The rules

All of it follows from the house's name, the window's place and the hour of the player's own clock; nothing is sent, and no day counts, so every night is alike.

1. The house is the one behind the nearest door that leads indoors, within 2,200 units (the height counts half; sewers do not count).
2. It is lived in if a living person is inside, or a bed and somebody's name on the house or on a thing in it. The engine cannot see that from the street, so
   `openmw/files/data/windows/windowglow.yaml` names the few empty houses, the four inns whose names do not say so, and the window textures. **No places, sizes or pictures are in it.**
3. The hours: `openmw/components/sceneutil/windowglow.hpp`, plain C++ without a renderer. A test holds it to the tool. A lamp takes three minutes of the game to come on or go out.

Limits: names are the English ones; in another language inns close as homes do and empty houses would be lit. A house whose people a player killed stays lit. A building whose panes are part of its mesh (an
inn with twelve) is one window.

## The look (computed on the host, not the engine)

`light = warm (1.0, 0.64, 0.31) * glow * clamp(floor + gain * brightness of the texture, 0, 1)`, added after the scene's light and before the fog. Not simply a brighter texture: amber glass is a nearly black
picture and would stay dark, so it has a floor; leading stays dark; of woven reed the holes shine (a negative gain).

**The brightness** is `0.3 r + 0.59 g + 0.11 b` of the base texture as sampled, in the file's own values (not made linear), before grain, vertex colour and wetness. The pictures were made so; with other weights the
three numbers per texture must be looked at again. Seen: Pelagiad, Balmora, Seyda Neen, Skaal. Not seen: Mournhold's two textures.

## In the new material table (a proposal to parts material, world and lead)

| who | needs | size |
|---|---|---|
| material | three numbers (`glow`, `floor`, `gain`); `glow` 0 means no pane, so no flag. They are part of what tells two materials apart: `tx_shack_screen` shines on `ex_de_shack*` only and gets two slots | 12 bytes, kept free in the material's block (`docs/webgpu-engine/material.md`, 9434ffc10); no new texture, binding, module or value between the stages |
| world | a pane is a group of its own, not merged into a chunk: two houses share the texture, not the hours. At entry it asks for the nearest door and keeps `Lit { from, to }`. It passes the three numbers when it asks for the material, which cannot see the mesh's name | at most 29 lit panes in 3x3 cells, 44 in 5x5, 52 in 7x7 (counted) |
| the frame | how lit the group is, 0 to 1. Not in the group's flags: no shader reads them. It is the fourth number of the normal matrix's first column (`GpuGroupMatrices.normal[3]`), written every frame anyway: reserved for this by the lead from step 2 on, 0 in step 1 (`gen_types.hpp` version 1) | 0 bytes |
| shader | `if (glow > 0) colour += warm * light * glow * clamp(floor + gain * luminance, 0, 1);` | a branch, no variant |

- **Not before step 2:** it needs the hand-written shader; step 1 runs today's baked modules unchanged. Nothing in step 1 changes for it.
- **By day too:** a pane taken out of its chunk gets a light list of its own, so its daylight can differ a little from today's. Compare one pair of pictures.
- **Far away:** the same rule for distant objects, so a town is seen from a hill. The nearest door must then be known for cells that are not active. To settle with part world once step 1 stands, with the door search.
- **HDR and bloom** take it as any bright surface. The shadow passes skip it. The water's mirror shows it only once that pass is on the new path; until then a lit window has a dark reflection.
- **Low tier: yes.** Computed: one texture brightness and about ten operations on pane pixels, one comparison elsewhere, and at most 52 small draws that culling cuts further. No pass, no light. Not measured.
- **WebGL2** keeps dark windows unless somebody asks for it there.

## To decide

1. Closed shutters in Seyda Neen: dark as they are, or thin lines of light between the boards? Advice: dark.
2. Every lived-in house lit at 21:00 (now), or about three in ten dark, as the ticket had it? Advice: as now, so that a dark house means an empty one.
3. The same pattern every night (now), or another one each day, as the ticket had it? Advice: as now: players whose day differs still see the same windows.

## The asset pack's houses (28 December 2026)

Played on the high setting, only Balmora's windows shone. Caldera, Pelagiad and Seyda Neen stayed dark, on both renderers. The live site and the harness
load the asset pack, whose common houses and reed shacks have glass, walls and roof in one picture (`tx_nordcommon_atlas`, `atlad_shack`). The list knew
the retail names only, so there was no pane to light. The tool and its test read the retail models, and so did not see it.

- A pane in the list may have an `area` (u0, v0, u1, v1) now. `WindowLights::light` splits the triangles painted with it from the shape and hangs the lamp
  above those alone. No shader changed.
- Window glass also stays out of our own load-time atlases, which have no file name to be known by (`SceneManager::setAtlasKeeps`).
- `windowglow.test.ts` reads the pack when it is there: every model with a window that shines must have a pane the list knows.
