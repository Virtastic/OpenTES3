# 2556: a blow at a quest's opponent was an assault while he waited for his fight to go on

- **Where:** `server/src/core/calledout.ts` (`owed`), `server/src/phase/fork.ts` (`setOn`), `server/src/server.ts` (`questFoesOf`, `QuestFoes`), `openmw/files/data/scripts/mp/avatars.lua`, `openmw/apps/openmw/mwmp/puppets.cpp` (`isAvatarFoe`),
  `mwmechanics/mechanicsmanagerimp.cpp` (`canCommitCrimeAgainst`). What findings [1378](1378-quest-fight-over-once-you-left.md), [2544](2544-calm-after-a-death-in-his-own-room.md) and [2554](2554-the-party-parted-and-he-stood-calm.md) left open.
- **What the player sees:** a quest sets somebody on you, you get away, fall or leave the party, and he stands there calm. After a return that lasts some seconds, after a death until you walk up to him. Whoever strikes first in that time has a bounty of 40 for assault,
  is thrown out of the guild if he is a member of it, and may have a murder on top when he dies.
- **The original:** he would be in the fight all the time. A blow at somebody who fights you is no crime.
- **Who:** everybody, alone or in a party. **Severity:** medium (gold, rank), rare. Read in the code, seen by nobody.
- **Fix (OT3-3476):** the server keeps the quest's order with the character. As long as it stands, a blow at him is no assault, and his death a murder only if he had seen a real crime of that player's. That a quest wants somebody dead is no excuse, as in the original: only that it set him on the player.
  - The stages are compared at the moment of the blow. Once the quest has gone on without the fight, a blow is an assault again.
  - A friend of the party who stands beside the player and sees the same world is excused too, as in finding [1615](1615-striking-back-was-an-assault.md). A stranger is not, and not a friend who goes to him alone.
  - A fight between two others (Ignatius's robots, finding 1478) excuses nobody.
  - Whoever the quest has set down or switched on has no private fight, and the simulator judges the blow. It is told beforehand whom a quest has set on whom.
- **Kinder than the original in one case:** somebody the player has calmed with a spell can be struck without a crime, as long as the quest's order stands.
- **Not covered:** an opponent whose line can be said again (finding [1379](1379-carnius-calm-after-a-broken-off-fight.md)). That order is not kept; talking to him starts the fight.
- **Proof:** `server/test/questfoe2556.test.ts`, `friendlymatrix.test.ts` (the engine's own function), the Lua runner's "QuestFoes" checks; not run yet, not played. No switch: it is the original's rule. **Needs:** peer image (server, Lua and C++). The same Lua and C++ are in the engine image and do nothing there.
