# 686: an NPC a quest gave an item to could never be fought by that player

- **Where:** `server/src/phase/fork.ts` (`request`, `join`, `onDeath`), `server/src/phase/facts.ts` (`withGift`),
  `server/src/server.ts` (the fights' `writeFacts`), `server/src/core/worldstate.ts` (`variantInv`).
- **What:** a peaceful townsperson is fought in a private copy (OT3-269). The server refused that copy when the player's
  world already held anything about the NPC, and an item a quest put on them (`AddItem`) or took from them
  (`RemoveItem`) counted. The sim peer holds the blow back for the copy, is told not to land it, and nothing says so:
  every blow of that player on that NPC does nothing, for good.
  - A quest that starts the fight itself (`StartCombat` after the talk) asks through the same function and was dropped
    as well ("talker fight fork refused"). Read in the code, not played.
  - A friend who had done the same quest was left out of a fight the other had started.
- **Live:** 216 h of logs hold 8 `additem` facts and no refused quest fight. A refused blow writes no log line.
- **Reproduce:** `server/test/giftfight686.test.ts` (one player, and three friends).
- **Who:** everyone, alone too. The retail tables name 289 people and things a quest gives an item to or takes one from;
  50 of them also have a fight scripted, such as Therana, Pemenie, Mastrius and Eleedal-Lei. **Severity:** high.
- **Fix:** such a fact is no absence, so the fight starts. A character has one fact per NPC, so the fight's own fact
  carries the item, as a lock's does (OT3-1458). The copy has it on them, and it is the player's again when the fight is
  dropped.
- **Not covered:** an NPC a quest moved inside the same cell (`moved`) is refused in the same way (seen in the same
  probe). Their copy would have to start where the quest put them. An item a quest gives in the middle of the fight is
  still lost.
- **Proof:** three tests on the wired server, all fail before. Server rebuild only; not run on a real peer. OT3-2115.

**Game proof:** s2149, written and not run (it needs the sim peer): the sculptor of DA_Boethiah gets the gold
and the book as the quest gives them, and then a real sword blow must start the fight.
