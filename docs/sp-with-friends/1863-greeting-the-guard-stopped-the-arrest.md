# 1863: greeting a guard who was on his way to arrest somebody else stopped the arrest

- **Where:** `server/src/core/worldstate.ts` (`npcBusyFor`), used by `core/quests.ts` (the talk and its hold).
- **What:** a guard runs after a thief. Another player, a friend of the thief's or somebody who only wants to ask the way, talks to him. He stops where he is and stands
  there for as long as the talk is open, up to two minutes for each player. The thief walks off.
- **Why:** whoever is talked to is held in place for the talker, by a standing order on top of what he was doing. A pursuit has the same priority as that
  order, so the newer one wins. An NPC who fights, follows or leads another player was already left out and answers walking; a guard
  on his way to an arrest was not, though the simulator names the player he is after (finding 1752).
- **How to reproduce:** `server/test/chasetalk1863.test.ts` on the real server: the simulator is told to hold the guard.
- **Who:** everybody near an arrest; a thief with a friend could avoid every one. **Severity:** medium. **Live:** 8093645c holds him as well, by its source.
- **Fix:** such a guard answers walking, like one who fights. If he sets out during a talk he is let go within the next pass, and the window stays
  open. He still stands for the thief themself, and for everybody once the fine is paid or the thief is out of sight.
- **Proof:** the test above (both parts failed before). Not played.
- **Needs:** server rebuild only. **Ticket:** OT3-3087.
