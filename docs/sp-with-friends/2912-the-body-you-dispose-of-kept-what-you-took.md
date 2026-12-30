# 2912: what you took from a body as you disposed of it was taken out of your pack again

- **Where:** `server/src/core/worldstate.ts` (`enabled`, `ownBody`, `containerOp`, `bodyLooked`), `server/src/core/quests.ts` (`refusedAcrossPhase`,
  `activated`).
- **What:** seen live on 25 December, in one fight. Whoever a player kills in a private fight is out of their world from then on; the body on
  their screen is a record of its own (finding 069). Three things did not know that record:
  1. **"Dispose of Corpse" lost the loot.** The button takes everything and hides the body, both in one frame. The page looks once a second
     what has been switched off in the room, and told the server so. The server took that for a quest's Disable, which clears a body away for
     good (finding 1140): the record went. The six things taken arrived just after it and were refused, and a page that is refused a take takes
     the thing out of the pack again. The body was hidden, so nothing could be fetched a second time.
  2. **The first click was not heard.** The page says of every click on a scripted person that it happened. For this body it was refused, so the quests'
     code did not know of the click. The loot window opened all the same.
  3. **A take before the simulator had said what is on the body was refused**, and lost in the same way. The opening waits for that answer since
     finding 069; the take did not.
- **Live:** 1 and 2 are in the log of 25 December (six takes refused as `absent_in_phase` right after the body was switched off). 3 was found by reading.
- **Reproduce:** `server/test/bodyclick2912.test.ts`.
- **Who:** everybody who disposes of the body of a peaceful or quest NPC they killed. **Severity:** high (loot lost for good).
- **Fix (server only, so pages that are open already have it too):**
  1. Every script's report names its script; one without a name, about a body that lies there for this player, is a hand's disposal. It changes nothing
     on the server any more. What was taken counts, each thing once.
  2. A click on a body that is the player's own to search is heard, once. Talking to him is refused as before.
  3. A take made before the simulator has answered waits for the answer, like the opening.
  Nobody else gets nearer to a body: the same test decides as for opening one. A quest's script still clears a body away.
- **What changes for the player:** a body disposed of stays away until the page is loaded anew; then it lies there again, empty, for as long as other
  bodies do. It is so for the bodies everybody shares since finding 158. Before, the server kept it away, together with the loot.
- **Also found:** the same report about a body everybody shares could hide a quest NPC in the world of the one who disposed of it. It is dropped as well.
- **Proof:** 7 server tests; 4 of them fail before the mend (the six takes, both clicks, the NPC hidden for a passer-by). 177 neighbouring test files pass. Scenario s2496 (part 291201) is written, not played. OT3-3830.
