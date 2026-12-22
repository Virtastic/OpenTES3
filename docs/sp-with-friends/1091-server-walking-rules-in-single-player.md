# 1091: two walking rules of the server's simulator ran in single player

- **Where:** `openmw/apps/openmw/mwmechanics/aipackage.cpp` (`clampWalk`), `aicombat.cpp` (`isCliffToSide`),
  `pathfinding.cpp` (`buildPathByNavMesh`).
- **What:** in a single-player game
  1. a companion, an escort or an enemy whose straight way led over a drop of more than 300 units stopped at the edge for
     10 s, and never went on when the drop was more than 1000; the original simply walks on. The same guard kept a
     fighter from side-stepping towards a drop. This is the cliff guard of findings 144 and 145 (OT3-1611), written for
     the shared world, where a lost escort is lost for everybody;
  2. a wandering creature or person with no way over the navmesh to the spot it had picked walked there in a straight
     line, through whatever was between, where the original stays and picks another spot. The line was added for the
     first seconds in a cell, when the browser is still building the navmesh, but it was taken at any time.
- **How to reproduce:** single player, a follower behind you, jump down a cliff of about 500 units: the follower waits
  10 s at the edge. The second one was read in the code against upstream OpenMW, not seen in play.
- **Who:** every single player.
- **Severity:** low to medium: the companion that does not come.
- **Root cause:** neither rule asked where it was running.
- **Fix (OT3-2368, engine rebake):** the cliff guard runs in the server's simulator only. The straight line is taken in the
  simulator as before, and in the browser only while navmesh tiles between the two points are still being built.
- **Proof:** `server/test/ledgeguard.test.ts`, the two tests "finding 1091" (both fail on the old source).
