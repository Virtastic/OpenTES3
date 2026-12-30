# 2558: what a friend had laid in was on the dead companion for its owner only

- **Where:** `server/src/phase/followerpack.ts` (`bury`, `handled`), `server/src/core/worldstate.ts` (`containerOp`).
- **What the player sees:** you put something into your friend's companion (Calvus, a slave, somebody on an escort), who carries for both of you. The companion dies. You search the body and what you laid in is not there. Beside an NPC only the friend's quest names, the body gives you nothing at all.
- **Cause:** finding [743](743-companion-body-cannot-be-searched.md) made what the owner gave it the owner's. Nobody had thought of what the friends gave it: it went the same way. The owner could take it and hand it back. If they had logged out, or did not look, it was out of the friend's reach. In the original one body holds everything.
- **Who:** a party with a companion. A bound quest thing was never at risk, a friend cannot lay one in; the things quests ask for that anybody can carry, goods and gold were. **Severity:** medium, rare. Read in the code, seen by nobody.
- **Fix (OT3-3411):** the pack keeps whose each thing is until somebody takes it out. On the body the friend finds what was theirs, and the owner finds it too, so a thing on its way from one to the other still arrives. It is there once: when one takes it, it goes from the other's. The same when the owner was away as the companion died.
- **As before:** the NPC's own gear, one copy each (743, 1425); what the owner gave is the owner's; of an NPC only the friend's quest names, nothing but your own things (496).
- **Left:**
  - A hireling is alive at his place again for the friend once they leave (1425). From then on the thing lies on the owner's body only. That may
    stay: it is not lost. The owner's body keeps it, across reloads, for as long as he is dead for them, and they can take it and hand it over. To
    leave it with the friend as well would need a dead and a living one of him in one place for the same player.
  - A companion who was sent away and is killed afterwards: finding [2559](2559-killed-while-he-waited-with-all-he-carried.md).
  - Laid in before this build: the owner's, as until now.
- **Who joined after he was hired:** finding [2516](2516-the-friend-who-joined-after-the-hiring.md).
- **Read and found in order** (with tests in the same file): the other one takes it out of the living companion, once; dismissed far from home, either takes it out; dismissed at home, it waits for the next hire and is on him when he is fought; its owner goes through a door or logs out; bound things; a pack rat that walks, stays or is killed, with either of the two leading.
- **Review (same ticket):** only who was on this very walk when he died finds their thing on the body. A friend who had meanwhile hired the same man themselves lost their own pack with him.
  Which bodies hold the same things is told by a number of the pack's own: every body made from one pack has it, and the next companion another.
  So a thing is there once as well when he is dead for the friend only and still walks for his owner, who was not there (693).
  The two commits of the review, 4b6c2460a and 5c71d62df (finding 2559) belong together: do not take one without the others.
- **Proof:** `server/test/companionquestthing.test.ts` (the cases of bcc3aef52, never run before, two of them put right, and six new ones), not run yet, not played. No switch: it is the original's body. **Needs:** server only (peer image).
