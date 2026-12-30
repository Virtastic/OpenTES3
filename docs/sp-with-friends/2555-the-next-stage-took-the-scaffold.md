# 2555: the leader's next building stage took the scaffold from under the friend

- **Where:** server `src/server.ts` (`changeFact`), `src/plugins/builtin/strongholds.ts` (`builtUp`). What finding [2381](2381-the-tower-went-from-under-the-friend.md) left out.
- **What the player sees:** you stand on the scaffold of a friend's stronghold, or on the wall of Fort Frostmoth, while the friend is indoors or a cell away and their quest goes on. What you stand on goes, you fall and take the full damage.
- **Cause:** 2381 spares the first fall after a change of worlds. Here no world changes: the leader's own story switches one thing off, and everybody who sees the leader's world is only told so. The building scripts of the
  strongholds wait until the player is out of the cell, and that is the leader; inside their hall counts as out. The walls of Fort Frostmoth, the rock at Khartag Point and Raven Rock's sites are the same.
- **Second part:** whoever arrives at a stronghold's site or at Raven Rock other than on foot has the first fall free, because the roof they come out on may stand for somebody else only. Missing in that list: Fort Frostmoth, whose towers' upper
  doors lead out on walls that go with the attack (566 units up), and Khartag Point with its scaffold and shrine (over 800).
- **Who:** a friend in the leader's world. **Severity:** medium, rare. Read in the code and in the game's scripts, seen by nobody.
- **Fix (OT3-3482):** a thing (not a person) that the leader's story takes away gives everybody else who sees it go one free fall within ten seconds, as in 2381. The leader pays for their own, as in the original. The two places are on the list.
- **Side effect:** at those two places the first fall within ten seconds after a door, a teleport or a login is free for everybody, as it already was at the strongholds.
- **Not changed:** whoever stands where the next stage puts a wall is left to the engine, which pushes them out.
- **Hirelings:** the simulator is told of the leader's new state for everybody in it, so finding 2382 covers those who walk with the friend.
- **Proof:** `server/test/scaffoldgone2555.test.ts`; not run yet, not played. Needs the peer image.
