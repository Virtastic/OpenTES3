# 1662: what came into view between two borders was read with the game stopped

- **Where:** `openmw/apps/openmw/mwworld/scene.cpp` (`prefetchNearbyFiles`), `mwmp/walkahead.hpp` (new).
- **What:** files are asked for ahead of time at a cell border: every cell the distant terrain reads *from where the player
  stands then* (findings 661, OT3-762). But the terrain follows the player. On the way to the next border more cells come into
  its reach, and it reads their houses, rocks and trees in that frame. Nobody had named them. Only the next ring of cells round
  the grid was named on foot, and that is nearer than the terrain reads.
- **What the player sees:** short stops while walking or running into land they have not seen, not at a border.
- **Who:** everybody on a first visit to a place; worse on a slow line. **Severity:** high.
- **How found:** reading the terrain's rule against what is named, then counting on the retail data.
- **Fix (OT3-2854, engine rebake):** every 512 units the same rule is asked from a point ahead of the player, 6 s at their own
  pace (3,000 to 6,000 units), and what is new is named, in the background, after the cells round the player. The files go to
  the device's store, not into the memory of the present place. `?pfwalk=0` switches it off, `?pfarea=0` too.
- **Counted** (four walks of 3 to 7 minutes at 400 units a second, retail archives without our own pack, 2 MB pieces, first
  visit; a model, not the game). Pieces the game waited for, all four walks together:

| line | view | before: at a border, between | after |
|---|---|---|---|
| 20 Mbit/s | 8192 (low) | 1, 29 in 19 stops | 0, 5 in 3 stops |
| 20 Mbit/s | 12288 | 3, 52 in 30 stops | 0, 0 |
| 20 Mbit/s | 24576 | 0, 33 in 20 stops | 0, 12 in 2 stops |
| 5 Mbit/s | 8192 (low) | 14, 40 in 25 stops | 15, 21 in 10 stops |
| 5 Mbit/s | 12288 | 10, 52 in 30 stops | 18, 27 in 14 stops |

- **What it costs a slow line:** 1 to 3 pieces of about 400 fetched and not used. At 5 Mbit/s some waits move to a border.
- **Proof:** `server/test/walkahead1662.test.ts` compiles the rule and walks it: of 55 to 232 cells a walk that came unnamed, none to 4
  still do, and each is named 1 s or more ahead at a run. Not run in the game: s2069 and s2070 (`sfsMiss`, `sfsStallMs`).
