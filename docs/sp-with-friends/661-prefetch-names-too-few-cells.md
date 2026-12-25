# 661: the prefetch asked for fewer cells than the distant terrain reads

- **Where:** `Scene::prefetchGridArea` (`openmw/apps/openmw/mwworld/scene.cpp`), new
  `mwmp/gridloadcells.hpp`, `RenderingManager::getTerrainReach`.
- **What:** entering the outdoors reads the ground and buildings of every cell the distant terrain covers,
  with the game blocked. The page is told beforehand which files those are, but only for cells within the
  viewing distance (three at most). The terrain reads further, twice over: it is given the viewing distance
  over cos(half the field of view), about a quarter more, and it loads whole blocks of 2x2 or 4x4 cells when
  any part of one is in reach.

  | off the prison ship | cells read | cells named before | 2 MB pieces only the rest use |
  |---|---|---|---|
  | low tier (8192) | 13 | 9 | 1 |
  | 12288 (mid tier) | 16 | 16 | 0 |
  | 16384 | 32 | 20 | 6 |
  | 24576 (high tier) | 84 | 40 | 14 |

- **What the player sees:** a longer loading screen, and freezes of 0.3-2 s after it as the distance fills
  in: buildings on the skyline appear late.
- **Live, 2026-12-10..22:** new characters leaving the ship waited on `Morrowind.bsa@48`, `@58`, `@164`, `@276`
  and the asset pack's `@42` and `@66MB`, 3 to 5 sessions each, `pf=0`. Those are exactly the six pieces of
  the 16384 row. `@50` and `@262MB` (6 sessions) are among the high tier's 14.
- **Reproduce:** `server/test/gridloadcells.test.ts`.
- **Who:** everyone who streams the hosted data, at every crossing and door outdoors. **Severity:** high.
- **Fix:** the cells come from the terrain's own rule, on the same tree and distance, nearest first. A
  door's area is now listed a few cells a tick (3 ms): the high tier's 84 cells in one frame would have been
  a hitch of its own.
- **Proof:** the test failed first (it compiles the rule with the host compiler, and pins the lines of
  `quadtreeworld.cpp` it copies). The retail numbers are from a simulation over the retail files, not a run.
  Needs an engine rebake. OT3-1922.
