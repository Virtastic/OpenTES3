# 930: an Intervention listed every exterior cell of the world, and landed on files nobody had asked for

- **Where:** `World::getClosestMarkerFromExteriorPosition`; found when finding 922 left the Interventions out.
- **What:** the nearest shrine or fort was found by listing the references of all 1559 exterior cells in the frame of
  the cast. Prison markers (an arrest) are searched the same way. The landing's files were then read with the game stopped.
- **Who:** everyone with the spell, a scroll or an amulet, and whoever is arrested. **Severity:** low.
- **Fix (OT3-2301):**
  - `mwmp/nearestmarker.hpp` looks from the player outwards, ring by ring, in the order the old rule broke ties, and stops at the
    first marker: 152 cells in the median for a fort, 173 for a shrine. The cast uses the same search.
  - For a player who has the magic, the landing is looked for in slices of 2 ms and the 3x3 cells around it are
    fetched as a trip (finding 922; `?pftravel=0`). 62 to 110 MB where nothing near was visited, all landings of the world 190 and
    150 MB. The distant land beyond is not.
- **Proof:** `idleaheadrules.test.ts` compares 4000 random worlds with the old search. Not run in a browser. **Engine rebake**; the sim
  peer uses the search too, so a peer rebuild with it.
