# 1325: With players in five places or more, an escort with a far goal walked straight on instead of round things

- **Where:** `openmw/components/detournavigator/simtileshare.hpp`, `navmeshmanager.cpp` (`getAreaRadius`), used by `PathFinder::buildLimitedPath`.
- **What:** a goal far away is planned in legs, as long as the navmesh reaches. Finding 1750 lets the circle of tiles stay up to three tiles
  behind its player, and the length of a leg did not allow for that. The leg ended where no tile is, which now means "straight on".
- **How often (computed):** a player walking with an escort up to 450 units ahead, places far apart:

  | places | legs that ended past the tiles | after | length of a leg after |
  |---|---|---|---|
  | 1, 3 | 0% | 0% | 8,192 u |
  | 5 | 44% | 0% | 6,090 u |
  | 8 | 76% | 0.3% | 4,350 u |
  | 12 | 64% | 0.1% | 2,610 u |
  | 20 | 53% | 0% | 870 u |
- **Who:** escorts and travellers outdoors with players in five or more places. Before finding 1750 they stood still. **Severity:** medium.
- **Live:** no; it comes with finding 1750.
- **Fix:** a leg is three tiles shorter when the tiles are shared out. With one to three places nothing changes.
- **Left as it is:** from about 70 places far apart a circle is under three tiles, so a player can stand outside their own; walkers there use the
  path grid or go straight on, up to the first cliff.
- **Also corrected:** a tile is 870 units, not 435 (tile size 128, cell size 0.2; the 825 tiles of a real `navmesh.db` span the 3x3 cells about
  Seyda Neen, 29 a side). The table of finding 1750 had every reach at half.
- **Proof:** `server/test/navreview.test.ts` (fails with the old length). Syntax gate. Not run in an engine.
- **Needs:** peer rebuild. **Ticket:** OT3-2892.
