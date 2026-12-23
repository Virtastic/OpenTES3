# 1750: With players in several places, enemies in the wilds cried out and ran instead of attacking

- **Where:** the simulator. `openmw/components/detournavigator/makenavmesh.hpp` (`shouldAddTile`), `navmeshmanager.cpp`,
  `openmw/apps/openmw/mwmechanics/pathfinding.cpp` (`buildPathByNavigatorImpl`), `aicombat.cpp` (`attack`).
- **What:** walkers plan over a navmesh of at most 1,024 tiles (870 units each; corrected in the review, finding 1325: the first version said 435, and every reach was half of what it is). In single player all of them lie round the one
  player. The simulator cut them into equal parts, one for its own body and one for the **middle** of every occupied cell:

  | occupied cells far apart | before: reach from the middle of the cell | now: reach from the player |
  |---|---|---|
  | 1 | 11,110 u | 15,690 u (as in single player) |
  | 3 | 7,860 u | 12,910 u |
  | 8 | 5,240 u | 7,830 u |
  | 20 | 3,430 u | 5,000 u |

  A cell is 8,192 units wide, so from seven places on a player in the corner of a cell had no tile at their feet, and an
  enemy beyond them lost its own earlier.
- **What the enemy did there:** no tile was taken for "there is no way to the target". The plan then falls back to the cell's path
  grid, and 1,031 of the 1,178 outdoor cells with somebody in them have none (counted in the retail files). With no plan at all
  `AiCombat` says "flee" and runs. The same happened on arrival, until the tiles of the new place were built, and indoors in 37 rooms
  without a grid that players can reach (98 people and creatures with the two test rooms: Magas Volar, the Bitter Coast grottos, most shipwrecks).
  Companions and escorts simply stood.
- **Also:** the tiles were built nearest to the simulator's own body first, so whoever stood farthest from it waited for everybody else's.
  Each time a door moved, every body size looked at some 840 tiles for every occupied cell.
- **Who:** everybody outdoors once players are in several places: about seven for a player in the corner of a cell, fewer for an enemy farther out. **Severity:** high. **Live:** the build that is live (8093645c) has it.
- **How it was found:** by reading and counting. No line in the logs names it; it was not seen in a run.
- **Fix:**
  - The tiles go round the players, each circle as wide as in single player, and all are made smaller by the same amount only when they do
    not fit. What two circles share counts once, so thirty people in one town cost about as much as one (`simtileshare.hpp`).
  - The simulator is started with 2,048 tiles of 2,048 polygons (both share 22 bits; the busiest of 833 real tiles has 85).
  - Each player's tiles are built in turn.
  - No tile means "no navmesh": the path grid, or straight on where there is none, as the original does. The plan is made again when the tiles are there.
    On the simulator that straight leg still ends at the first cliff (finding 144).
- **Left as it is:** from about 27 places on the circle is smaller than the reach of a long fight (4,096 u); beyond it people walk by the grid or
  straight on. 4,096 tiles would be possible (1,024 polygons each).
- **Cost:** up to twice the tiles, about 7 MB for each body size when the pool is full (computed from the average tile, not measured).
- **Proof:** `server/test/simtileshare.test.ts`: the sharing itself is compiled and run, the callers are pinned. Syntax gate. Not run in an engine:
  s166 (a far creature gives chase) covers the first step only.
  **s2203** (unrun) is the run for it: three players in three far places by the edge of cells without a path grid, before placed enemies that
  attack on sight, and twelve protocol bots in twelve more places; each enemy must land a blow within 90 s, nobody may flee for want of a way, all must
  plan by the navmesh, and a companion must follow. `server/test/s2203plan.test.ts` computes the old rule there: no tile at any player, enemy or
  stop of the companion with fifteen places, tiles at every player with the three alone.
  The simulator says the ways in "[mp] combat way:" (navmesh, pathgrid, straight, flees), at most 6 lines a fight, at debug on a real server.
- **Needs:** peer and server rebuild; the engine takes the pathfinding change too. **Ticket:** OT3-2814.
