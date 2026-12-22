# 740: what a hired companion carries belonged to a room, not to who hired them

- **Where:** `server/src/core/worldstate.ts` (`containerOpen`, `containerOp`), new `server/src/phase/followerpack.ts`,
  `variants.lua` and `objects.lua` on the sim peer.
- **What:** a quest NPC who follows you (Calvus Horatius in Mournhold, the Bloodmoon bear, any escort) is your own copy
  (`phase/escort.ts`). Its inventory was still the container row of the cell it stood in:
  - Where they were hired, the companion share did nothing: every open and every put was refused as "not in your
    world", and the item jumped back.
  - Behind the next door it was another row, filled again with the gear they start with. What you had given them was
    gone, and the default armour could be taken a second time in every cell.
  - An actor's row is shared like a merchant's. Another player whose copy of the same NPC came into that cell found
    your things in it and could take them.
  - The sim peer laid the items on the NPC everybody else meets, never on the copy that fights beside you.
- **Live:** no trace of Calvus or the bear in nine days of the server log. Nobody has hired either yet.
- **Reproduce:** `server/test/companionpack740.test.ts`.
- **Who:** anyone with one of these companions. **Severity:** high (loss, duplicates, another player's items).
- **Fix:** the pack is kept on the character the NPC follows (`followerPacks`), from the first time it is opened, when
  the holder reads the copy itself. It has no cell, so doors, a relog, a peer restart and "wait here" change nothing in
  it. Friends on the same walk open the same pack: there is one copy, so an item exists once. Bound artifacts in it can
  only be taken out by their owner. The peer is told about each change under the copy's own name, and a copy that is
  stood up again gets the pack instead of the original's things.
- **Not covered:**
  - What the companion uses up on the sim peer (potions, arrows) is not reported, so it is back at the next stand-up.
    This is the same for followers that are not copies (the pack rat).
  - The items on a companion's body after its death (a separate finding).
  - Items handed over before this fix stay in the rows of those cells.
- **Proof:** five tests on a real server, all fail before. Lua runner: five checks. Not run with an engine. Server and
  peer rebuild (peer Lua); no browser change. OT3-2102.
- **In a browser:** `s1981` (two strangers hire Calvus Horatius) plays this with real clients and the real sim peer. Written, not run yet.
