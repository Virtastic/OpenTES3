# 791: quest items the game only hands out can be dropped, sold and given away, and hardly one comes twice

- **Where:** 65 items a line or a script puts straight into the pack, with no other copy anywhere: Caius's package and the notes for him, the Morag Tong's writs, Trueflame's pieces,
  the letters and deeds of the guilds and houses, Enamor, seven keys. `server/tools/quest-items.mjs`.
- **What the player notices:** a letter they were to deliver is sold or given away like any other thing, and the giver has no second one. For 26 of the 65 that is the end of the quest, for
  ten of these the end of a main story. The original lets it happen too; a quest item that lies in the world is bound here (DECISIONS-V2, OT3-410).
- **Who:** anybody, by mistake. **Severity:** medium, rare.
- **Fix (OT3-2360), behind a switch that is off:** `[economy] bindHandedOut = true` binds them as other quest items are: not dropped, sold, traded or mailed. They go into one's own chests, the
  body of somebody one has killed and one's own companion's pack, and are handed in, read, worn and used as before. A rule finds them, no list of names.
- **Given away before:** in a trade, one goes to a character who is on its quest and has none, from somebody who is not (never was, or has finished it), or who keeps one. Dropped: whoever picks it up has it.
  Stored: it comes out of the chest. Sold: the merchant keeps it and sells it back (finding [1163](1163-sold-quest-item-thrown-away.md)).
- **What was looked at in the game's files:** none has to be laid down. Four are looked for away from the player: the dwarven bone, Enamor and the forged land deed in a chest, the Heart of the
  Wolf in a body; all four are each character's own copy. Those a line buys or takes go with the line. Death drops nothing, an arrest takes stolen things only, into the character's own copy of the chest.
- **Left:** an item no journal entry goes with says nothing of whose it is: it comes back only from somebody who has two, to somebody who has none. Two friends who both have the quest and one item between them: staff can give another.
- **Proof:** `bindhandedout.test.ts` (the rule and what the scripts ask on the retail files; each way out and back on a real server, across a restart from off to on),
  `phasecopyloot.test.ts`, `scriptlocalcredit786.test.ts` (a friend is given their own with the credit, or can still ask). Not run yet on ot3-january. **Not played.**
- **Needs:** a server rebuild with new tables. No engine rebake.
