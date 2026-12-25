# 1868: robbing a shopkeeper and killing them when they came for you was no murder, and their private fight went on after the fine

- **Where:** `scripts/mp/avatars.lua` and `actors.lua`, `server/src/core/worldstate.ts`, `openmw/apps/openmw/mwmp/luabindings.cpp` (`noteCrimeFight`).
- **What:** you steal in front of a shopkeeper, they go for you, you strike back. From that blow on you fight a copy of them in your own world. (1) You kill them: no murder. In the original it is
  one, 1000 gold. (2) You get away and pay the fine: the copy goes on fighting you, your companions and your friends. In the original it calms down.
- **Why:** a theft, a trespass and a pickpocket are judged on the thief's own page. The simulator hears "this one fights me" and nothing of a crime, so the witness had seen none there. Since finding
  1615 a blow in a fight they began is no assault, which used to hide it. Finding 1867 is the same after an assault or a murder, which the simulator judges itself.
- **The trap:** "this one fights me" is also what the page says when a quest's script or a line of dialogue sends somebody at you (338 dialogue results in the game's files). That is no crime, and
  killing them is no murder. So not every such word may be filed.
- **Who:** whoever steals, trespasses or picks a pocket, is attacked for it and strikes back. **Severity:** medium. **Live:** no. 8093645c still counts the blow as an assault. It would have come with the
  release of 25 December.
- **Fix:** the page says in the claim whether this one saw a crime (`seen`: yes for a witness or an arresting guard, no for a script's fight), the server passes it on, and the simulator files a yes
  as a crime seen, like every crime judged there. A no is filed as nothing: a fight a quest began is not ended by paying a fine for something else. The two claims no longer hold each other back for
  ten seconds. An older page, and a fight told again after a restart of the simulator, say neither: as before, the fine ends the fight, and killing them is no murder.
- **A word that comes late:** crime, fight and payment travel one line in order, and a second word about an open crime is covered by the next payment. But the simulator keeps such a word for up to a
  minute until the actor or the player's body is there (finding 862). If the fine was paid meanwhile, the fight began after it and no payment could end it. Such a word is dropped now (`finesPaid`).
- **Proof:** `server/test/crimemark1868.test.ts` (the real server), the Lua runner (page and simulator, the late word), `friendlymatrix.test.ts` reads the engine's code. Not played.
- **Needs:** engine rebake (client Lua), peer rebuild (C++ and Lua), server. **Ticket:** OT3-3226.
