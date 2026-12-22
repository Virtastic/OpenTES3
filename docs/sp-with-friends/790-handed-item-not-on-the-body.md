# 790: a quest item handed to somebody was not on their body after a private fight

**Where:** any story NPC a line gives a quest item to (`Botrir` and Widowmaker, `Varus Vatinius` and Chrysamere,
`Louis Beauchamp` and the airship captain's journal: some 80 item and NPC pairs in the three masters), killed in the
killer's own copy of the fight. `server/src/core/worldstate.ts` (`forkCorpseAnswered`). Plane OT3-2359.

**What a player sees.** They hand the item in, kill the person later, and search the body: everything they carried is
there except the item. In the original game it lies on the body.

**Who is affected:** everyone, alone too. Medium: the item is gone for good.

**Cause.** A quest item on a body is paid to its killers at the death, so the body's list was cleared of every quest
item. The payment only knows what the NPC's own record carries. What a line had put into their pack was cleared and paid
to nobody.

**Fix.** Only what was paid is taken off the list.

**Proof.** `server/test/phasefork.test.ts`, "finding 790": a real server, the item handed over by a line, the private
fight, the death. The copy they fight carries the axe; the killer finds it once, the paid item is not there twice, a
bystander gets nothing. It failed before. Not played.

**Needs:** a server rebuild (peer image). No engine rebake.
