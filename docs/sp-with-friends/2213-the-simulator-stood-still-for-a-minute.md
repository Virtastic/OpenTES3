# 2213: The simulator stood still for up to 67 seconds in a single frame

- **Where:** `World::update` (`mwworld/worldimp.cpp`), `AsyncNavMeshUpdater::waitUntilJobsDoneForNotPresentTiles`; the simulator's settings
  are written by `buildPeerSettings` (`server/src/core/gamedata.ts`).
- **What:** the original keeps its loading screen up until the walking map (navmesh) about the player is built. On the simulator the "player" is its
  own body, which stands in Seyda Neen (`startCell`) for good. After every change of the outdoor places it holds, it waited, without any
  limit, for the tiles within 4 of that body. Meanwhile every NPC, fight and order of every player stood still, and the blows came in a heap afterwards.
- **Origin: finding 1750** (097f42964, in no released build). Before it the body had its own share of the tiles and they were built first, so
  the wait was short. Since then tiles are built for the players' places in turn, and the body has none of its own. A login in Seyda
  Neen asks for tiles there, and they wait in line with everybody's. When Seyda Neen is let go, 60 s after the last player left it, its tiles still
  in the line count although nobody wants them, and they come last: the wait was then the whole line.
- **Seen** in the logs of build 65b8c54f: 67.1 s with ONE player, who had left Seyda Neen a minute before and been in three other places;
  33.6 s, 20.2 s and 9.4 s in the class matrix, where people log in at Seyda Neen all the time. The cause was read in the code and fits the
  times in the logs; the log does not name what held a frame.
- **Who:** everybody online. A new character who takes the strider from Seyda Neen is enough. **Severity:** high.
- **Live** (8093645c): the same wait, but with the body's tiles first. Read, not measured.
- **Fix (OT3-3438, server only):** `wait until min distance to player = 0` for the simulator, which the engine takes as "do not wait". Browsers never waited.
- **What stands there without the wait:** the wait covered some 3,500 units about the body in Seyda Neen and nowhere else. A walker there whose tiles are not built
  yet now does what it does everywhere: it goes by the cell's path grid, or straight on up to the first cliff, and a straight plan is made again as soon as the
  tiles are there (`PathFinder::buildPath`, `AiPackage::doesPathNeedRecalc`; findings 1325, 1750).
- **Left as it is:** one thread builds the tiles, nearest each player first. With an empty `navmesh.db` and many new places the far ones can take over a minute.
- **Proof:** `server/test/gamedata.test.ts`, tests 2213 (the setting is written; the engine takes 0 as no wait; its default stays 5).
  **Played** on build 65b8c54f plus this one line, script classes on, one run each. Longest frame in "[mp] sim frame", without the line and with it:

  | run | without | with |
  |---|---|---|
  | class matrix, "rest" (34 quests) | 33.58 s | 0.41 s |
  | class matrix, "main" (14 quests) | 9.44 s | 0.49 s |
  | one player's route | 67.12 s | 0.33 s |
  | 200 bots | 5.95 s | 0.55 s |
  | 100 bots in Seyda Neen, Balmora and the quest places | not played | 0.45 s |
  | 100 bots, all in Seyda Neen | not played | 0.32 s |
