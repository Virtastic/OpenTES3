# 1498: four people a quest moves to another cell were hidden there for the very player whose quest moved them

- **Where:** `server/src/core/content-table.ts` (`selfHiddenRefs`, `adoptContentList`), `server/src/core/worldstate.ts` (`rehomeEnabledRow`), `server/src/server.ts`. Found reviewing the
  fix of [1570](1570-nobody-hid-them.md) before it was merged. Only with `[sharing] scriptClasses` on.
- **What the player would have met:** Aldam Berendus does not stand at Raven Rock once the colony has grown, Shunari Eye-Fly is not in the Temple Gardens of Mournhold when she has
  asked to be met there, Apronia Alfena is not in the bar of Raven Rock, Unel Lloran not in its mine. Apronia's and Unel's scripts would show them again. Aldam's and Shunari's do not.
- **Who:** everybody whose quest gets there, alone too. **Severity:** high for the switch. Never live.
- **Root cause:** the scanner lists a person under the cell they are placed in, and under each cell a quest moves them to (`home` names the first). 1570 files the hide of a new game for
  every listed row, so in the second cell as well. The page moves them in and then applies the hides of that cell.
- **Two more in the same place:**
  - An actor that somebody's quest has brought in walks into the next cell: the hide of its home cell went with it ([047](047-npc-hidden-indoors-reenabled.md)). With the switch on nobody makes the
    report again, so until the next login or load of that cell the simulator could have it standing for everybody.
  - Every adoption of a content list filled every loaded cell again and threw away what is kept ready for the next player who enters. Now only when the list has changed.
  - From the review: with the switch off (live today) that walk stores the hide in the next cell, and there it stayed after the switch was turned on. Whoever's quest brought the actor in later had it
    shown by its own cell and hidden by the next one. The simulator was told the same.
- **Fix (OT3-2833):** the hide is filed in the cell the object is placed in and nowhere else, and it stays there. With the switch off nothing changes: none of this is asked then.
- **Fix, second part:** with the switch on, a hide stored in a cell where the object is not placed is dropped when that cell is loaded (`dropWalkedHides`, logged as `world.walked_hides_dropped`).
- **Proof:** `server/test/selfhidden1570.test.ts`, "finding 1498", on the real server. The first two failed before, and so did the one from the review. The last takes every such object of the retail files: a player who began with the
  switch off, one who began with it on, the same after a login, one who has begun nothing, and a friend who joins the party later. Not played.
- **Needs:** the peer image (server only).
