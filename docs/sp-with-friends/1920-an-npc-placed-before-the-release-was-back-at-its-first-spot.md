# 1920: an NPC a quest placed within its own cell before the release was back at its first spot

- **Where:** `server/src/phase/relocate.ts` (`placedHere`), `server/src/core/worldstate.ts` (`placedBefore`), `server.ts` (`journalJoined`).
- **What:** when a quest script sets an NPC down somewhere else in the cell it stands in, the character's record keeps the place, and
  since finding 763 also the mark `here`, by which the sim peer gives them their own copy there. The build of 16 November stored the
  place without the mark. Such a record is valid, so nothing complained: the NPC simply stood on its first spot.
- **How to reproduce:** pass such a step on the build `8093645c`, log in on the release. By the retail scripts it is 32 NPCs: Karrod and
  the king in the throne room, Goval Ralen and the other matchmaking partners, Garding, Carnius Magius, Korst Wind-Eye, Sinnammu Mirpal,
  Falco Galenus and the Raven Rock settlers, the slaves Savile Imayn sells.
- **Who:** every character of the live build who is past such a step. A script places most of them only once, so it never healed.
- **Severity:** high for the quests that go on with the NPC at the new place, medium for the rest.
- **Fix:** at the join the server adds the mark, by the rule for a placing that happens now: only an actor, only where the record says it
  stands in its own cell, not one that the world hides, and not while everybody is fighting it (Dagoth Ur, and a page that comes back in
  the middle). Once; the next login finds nothing to do. Log line `phase.placed_before`.
- **Proof:** `server/test/oldplacing1920.test.ts` (real server, scripted sim peer, the record as the old code writes it): first and second
  login, a stranger, what lies under the placing, a door, one taken away since, one in another cell, one the world hides, the fight.
  Server rebuild only. Not played.
- **Left:** a character whose NPC was first brought in and then placed: the old build refused the placing and kept nothing of it. That NPC
  stands on its first spot until a script places it again (two guards in Raven Rock, Hroldar).
