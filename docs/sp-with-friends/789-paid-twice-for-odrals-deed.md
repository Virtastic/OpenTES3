# 789: the friend credited with a traitor's reward for Odral's deed was paid again for their own deed

**Where:** Crassius Curio (HH_ReplaceDocs 50, Amulet of Domination), Rovone Arvel (55, Murdrum Ring); also the letter to
Ocato from Skink-in-Tree's-Shade (MG_Guildmaster 20). `server/tools/scan-quests.mjs` (`localsAnsweredAbove`). Plane OT3-2300.

**What a player sees.** Two friends of House Hlaalu each carry the forged deed. One gives theirs to Crassius Curio
and both are paid. The other gives him the second deed and has two Amulets of Domination.

**Who is affected:** two friends on the same step who turn on Odral. Low.

**Cause.** The traitor's line pays, takes the deed and sets their own `givenDocuments` to 1. The line above it asks for that
local, so it answers from then on. Party credit hands a speaker's local on (finding 096), but only where the paying line
itself asks for it.

**Fix.** The scanner also names a local that makes another line of the same speaker and topic answer. On the retail data
that adds these three stages and nothing else.

**Not changed.** The credited friend keeps their own deed, as they keep any quest item. That they could still sell it to the
other traitor is mended by [1620](1620-paid-with-the-friend-and-again-for-ones-own.md).

**Proof.** `server/test/scriptlocalcredit786.test.ts` "789", which failed before; `questcredit.test.ts` and
`questscan.test.ts` pass. Not played.

**Needs:** a peer rebuild (tables). No engine rebake.
