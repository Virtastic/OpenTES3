# 622: a conversation's gift to, or move of, an NPC far away was lost

- **Where:** `server/src/core/worldstate.ts`, `scriptEffect`.
- **What:** a conversation can change an NPC in a cell nobody is in. The server drops such a report unless it knows the
  cell or the object. OT3-1458 made it accept objects listed in `ref-positions.json`, but that table has no NPCs. While the
  server held no document for the NPC's cell, the change was dropped as out of reach.
- **Houses:**
  - HH_DisguisedArmor 10 and 11: Nileno Dorvayn puts the orders on Neminda. Without them on the body, a player who kills
    Neminda fails the quest (stage 200).
  - HH_Stronghold 150: Llaals Ores, bought from Savile Imayn, stays among the slaves in Tel Aruhn.
- **Also:** the two other slaves Savile Imayn sells, Minabibi Assardarainat, Rabinna, the Raven Rock guards and miners.
- **Reproduce:** on a world where nobody has been to the Redoran council entrance, take the armour quest from Nileno
  Dorvayn, kill Neminda, open the body.
- **Who:** the first player there, alone or with friends. Once the server has a document for the cell it worked.
- **Severity:** medium: a failed quest or a missing helper, but only in cells the server holds nothing for.
- **Fix:** an NPC that a quest touches (`phase-refs.json`) counts as known. The change is still only that character's own.
- **Proof:** `server/test/scripteffect.test.ts` "finding 622" (times out before, passes after; a far object no quest touches is
  still refused). Not played yet. Needs a server rebuild.
- **Ticket:** OT3-1993.
