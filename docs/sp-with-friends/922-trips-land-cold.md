# 922: a strider, a boat, a guide, a Recall and a Follow all landed on files nobody had asked for

- **Where:** `mwgui/travelwindow.cpp`, `mwworld/scene.cpp` (`prefetchDestination`), `mwmp/areaprefetch.hpp`,
  `scripts/mp/social.lua`, `play/streamfs.js`.
- **What:** a door's far side is fetched while the player walks up to it. A trip lands in the frame it is chosen, and
  the first the page heard of the place was the loading screen.
- **What the player sees:** a long loading screen at the end of each first trip to a town, longest on a slow line.
- **Who:** everyone, at each place new to their device. **Severity:** medium.
- **Fix (OT3-1697):**

  | trip | asked for when | what |
  |---|---|---|
  | strider, boat, guide | the Travel window opens | the landing of every row; all landings before anything else |
  | Recall | within 10 s of the mark, the spell or the amulet being there, a login included | the whole area, once a session |
  | Follow, a party summons | the card appears (the next party frame, 2 s at most) | the whole area |

  The list is made 3 ms a tick, as for a door. On the page a trip goes after the cells around the player and before the
  area behind a door. `?pftravel=0` drops the trips, for a comparison on one build.
- **Also:** `[cell] load to= ms= sfsStallMs= nifMs= texMs= physMs=`, one line for each load; and the skeleton of women
  and the swimming animation of Argonians are named with the cell they stand in.
- **Against the draft** (`t012-travel-prefetch-r3.diff`):
  - It looked for the nearest temple and fort at every cell border while an Intervention spell or scroll was carried.
    That search lists the references of every exterior cell in the world: one long freeze. Left out (see below).
  - It listed the mark's area, up to 84 cells, again at every cell border.
  - It named the skeletons as `meshes/meshes/...`, so that part did nothing. The race's skin it added was named already.
  - `?pftravel=0` did not drop a trip to an outdoor place, the case it was made to measure.
  - The first row's whole area went before the second row's landing. Follow was not covered.
- **Not covered:** Divine and Almsivi Intervention. The search for the marker must be spread over many frames first.
- **Proof:** `areaprefetch.test.ts` (host compiler, the page's function, the wiring), `streamfs-area-prefetch.test.ts`,
  the Lua runner (the Follow card). s1612 is written, not run. **Engine rebake and page.**
