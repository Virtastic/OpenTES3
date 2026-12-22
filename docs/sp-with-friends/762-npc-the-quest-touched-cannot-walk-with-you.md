# 762: an NPC a quest had brought in could not walk with its player as their own

- **Where:** `server/src/phase/escort.ts` (`start`, `resumeWaits`, `gatherAt`, `releaseGuests`), `server/src/phase/layers.ts` (`walked`),
  `server/src/server.ts` (the escorts' `writeFacts`).
- **What:** an NPC who follows a player on a quest is that player's own copy, so two strangers can do the same quest at once. That copy was
  refused when the quest had brought the NPC in, and the order fell back to the one NPC everybody shares:
  - The first player walked away with the shared NPC. The next one with the same quest was told that the NPC follows somebody else, and could
    not go on.
  - An NPC who waits for a player who logged out did not follow them again.
  - A walk forgot where in the cell the quest had set the NPC down ([709](709-placed-at-home-then-follow.md) lets it start there): after it, the
    NPC was back at the first spot of the game.
  - A party leader whose own game does not have the NPC kept the friend from walking it.
- **How to reproduce:** two players at `B3_ZainabBride` 45 give Falura Llervu her clothes and ask her to come along. Only the first one can.
- **Who:** every player with an NPC a quest brings in and then lets follow: Falura Llervu, Itermerel, Tenyeminwe, Apronia Alfena.
- **Severity:** high: the quest cannot be finished while the other player has the NPC.
- **Fix:** a walk is one layer of the character's record of the NPC (finding 760). It is laid over what the quest did before and taken off at the
  end. Whether two friends can share a walk depends on where the NPC stands for them. A party leader whose own game does not have the NPC is
  lent it for the walk, or it would be gone for the friend who walks it; when they part, nothing of it stays with the leader.
- **Beside findings [708](708-a-gift-and-a-walk.md) and 709:** they let an NPC walk that was given something, or set down in its own cell. All three use the same
  helpers (`layers.ts` `standing`, `walked`).
- **Proof:** `server/test/questmpwalk762.test.ts` (real server, 7 cases; 6 fail with 708 and 709 but without this): two strangers for four such
  NPCs; through a door and a relog there; a logout where they set out; a leader without the NPC. Server rebuild only. Not run in a browser.
- **Left:** an NPC left behind for good in the cell where the walk began goes back to where the quest or the game has it there.
