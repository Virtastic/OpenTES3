# 1390: at every login a script had forgotten what it had done, and did it again

- **Where:** `server/tools/scan-quests.mjs` (`actsFromZero`), `server/src/core/content-table.ts` (`memberRestoreOf`),
  `openmw/files/data/scripts/mp/quests.lua` (`armOwnCellWatches`).
- **What the player sees:** most clearly at Maryn's chest in Raven Rock (Uryn Maren's house, `ColonyChestMaryn`): once
  `CO_6a` is at 10, five more raw ebony at each first visit after a login. Elsewhere people speak to the player again
  or attack again, and a disposition is set back.
- **Root cause:** a page that has just loaded holds 0 in every variable of every object. The character's own values come
  with the state of the cell, a moment after the player has walked in. For those frames the script runs from the start,
  and what it does then is lasting. The Puzzle Canal's bridges (886) are the same fault.
- **How many:** 186 of the 774 `client`-class scripts on placed objects, on 726 objects. What they repeat, by script (one can be in several
  rows): `Enable` 50, `Disable` 47, `ForceGreeting` 46, `Journal` 44, `StartCombat` 22, `SetFight` 14, `AddSpell` 11, `PlaceItem` 6,
  `SetDisposition` 3, `AddItem` 1. This is an upper bound: a stage already reached, or an object already
  shown, changes nothing when done again.
- **Who:** everybody who logs in again. **Severity:** medium.
- **Fix:** the scanner names such scripts, by comparing one frame from zero with one from each value the script gives a variable
  later. The server sends what they remember with the login itself, before the player can walk in, as it
  did for findings 117 and 130. The bound is 1,024 values instead of 512.
- **In the page:** once part of an object's memory is there early, the page would have filed the rest of it, still 0, over the
  stored value. It now waits for the state of the cell in every case.
- **Kept:** ebony already taken stays with whoever has it.
- **Not covered:** a script on an item carried in the pack; the sim peer's own first frame was not looked at. With script classes off a script
  must also be filed in the first place: [1391](1391-forgotten-with-script-classes-off.md).
- **Proof:** `fromzero1390.test.ts` (the rule; the login with classes on and off; the retail files) and the Lua runner's "finding
  1390"; the login tests and the first Lua check failed before the fix. The chest is read from its script, not played.
- **Needs:** a peer rebuild (tables, server) and an engine rebake. Plane OT3-2551.
