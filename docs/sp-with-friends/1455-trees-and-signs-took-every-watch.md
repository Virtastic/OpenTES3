# 1455: in Mournhold and the camps, trees and hanging signs left no room for what people remember

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`armOwnCellWatches`, `hasNothingToFile`). With script classes on.
- **What the player notices, 1:** a page files what the scripts of its cell remember, for at most 32 objects, in the engine's order: activators first,
  people last. In Godsreach (32 trees), the Great Bazaar (26 trees and 6 signs) and before the Temple (188 trees) nobody else is ever filed; the same in
  Raven Rock. Taren Andoren in Godsreach hides once, when his memory is empty: log in again while he is on his walk (MS_Adulterer 20) and he
  is gone, and the stage at the end of the walk never comes. Gaenor speaks to you again, Hroldar and Baro start over.
- **What, 2:** a hanging sign swings by a timer, and the page sent it for every sign, once a second: 26 signs in Balmora, 32 in each of four
  Ashlander camps. The server takes 20 such reports a second. After half a minute in Balmora, or 17 s in a camp, it refuses some of them, a quest's
  own among them, and writes a mark against the honest player.
- **Who:** everybody there, once script classes are on. Off, as live today, a page watches only the few scripts the server names. **Severity:** high.
- **Fix (OT3-2728):** a script that declares no variable, or that the game itself does not save (`DontSaveObject`: the signs), takes no watch and sends
  nothing. Where more than 32 are left, the scripts that stand there once come first and those that stand there by the dozen last.
- **What still finds no watch**, by a count over the retail files: the second half of the trees, the burnt-out torches of Temple Sewers West, 14 scaffolds in
  Raven Rock. They follow a global or the water anew.
- **Proof:** Lua runner, "finding 1455" (both checks failed before: nothing of Taren, 200 reports from ten signs). Counts by a scan. Not played.
- **Needs:** an engine rebake (client Lua).
