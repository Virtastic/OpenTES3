# 1990: an NPC a quest moved for you would not talk for a moment, because a stranger stood beside the same NPC at home

- **Where:** `server/src/core/worldstate.ts` (`refClaim`, `actorStreamedElsewhere`), asked by a talk, an activation, a script's local (`quests.ts`) and a blow (`combat.ts`).
- **What:** the server checks that an NPC is where the player says. It remembers for ten minutes in which cells the simulator shows an
  NPC, and it remembered that by the NPC alone, not by whose world it was for. A quest moves somebody for A only (Bolvyn Venim to the arena, Mehra Milo
  to Holamayan). While a stranger B stands beside the same person at home, the server has "seen at home". A walks in at the new place
  and talks: "streamed in another cell", refused. It ends with the next sample from the new place: one message in twenty, so about a second after
  the simulator has stood the NPC up there. The other way round too: A has been seen with him in the arena, B comes to his house and is refused.
- **What the player sees** (read in `quests.lua`, not played): the window does not open, and the line "... is talking to someone else, wait your turn" comes up,
  though nobody is. A second click a moment later works. Where the NPC speaks first (a forced greeting on arrival), the window that is already open is
  closed. No line of the quest is lost by the refusal itself: nothing was said yet, and nothing is taken back. A script's local said in that moment is
  not stored on the character, and a blow does nothing.
- **On the account:** each refusal of a talk, an activation or a local leaves a moderation note named **`ref_cell`** (log line `quest.ref_not_in_cell`, "actor streamed in another cell"). An honest player
  collects them. **Reading the list of the first week:** a few `ref_cell` notes from before this release say nothing about a player. A blow leaves no such note.
- **Reproduce:** two characters at an NPC's home, one gets the stage that moves the NPC, walks to the new place and talks at once.
  On the real server with the retail tables 5 of 54 moves to another cell were refused so: Gidar Verothan, Carnius Magius (twice), Marena Gilnith, Mehra Milo.
- **Who:** anybody whose quest moved an NPC while somebody else is at that NPC's home: the fuller the server, the more often.
  **Severity:** high for a crowd. **In the live build (8093645c):** yes, the same lines.
- **Fix (OT3-3143):** the claim is judged by the player's own world. An NPC that stands there in their world is there. A copy that was seen
  somewhere for another player's world says nothing about this player's; for them the game files say where the NPC lives. A made-up place is refused as before.
  A blow or a spell in the new place counts only once the player's own copy runs there. Before that (or when there is no room for a copy) it is
  dropped: the simulator finds a body by its number wherever it is loaded, so it would have hit the one at home, beside the stranger.
- **When there is no room:** the simulator holds 24 worlds a cell, 12 of them for people who only miss somebody (killed or gone for them), 18 for those with a quest
  person of their own; the rest is kept for private fights and walks. While it is full, such a blow stays dropped, until somebody leaves. The largest runs so far
  (five with 256 bots, at most 102 round one town, two with 40) never refused a world and never asked for more than 12 in a cell. That says little: nearly
  all those bots stood at the first step of their quests, so they shared one world. What a crowd with different records needs is being counted (finding 1763).
- **Proof:** `server/test/movedreach1990.test.ts` on a real server, both ways round, with the false claims that must stay refused, and the blow and the spell. `leaks1990.test.ts` goes through every line of
  the retail tables that moves a person. Played: `s1102` VERDICT 1990 PASS on the release head 36aaf16f6, 24 December, 15:37 UTC (`rc-36aaf16f/z0mehra2-on.out` 125): asked 49 ms after she was on the screen, she talks.
