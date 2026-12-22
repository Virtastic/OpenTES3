# 702: the crates bobbing in the Vivec Underworks used up the room's budget for doors and sounds (OT3-1984)

- **Where:** retail script `float` on 729 crates, barrels, bottles and boats in 68 cells; `server/tools/scan-quests.mjs`
  (run class); `scripts/mp/scriptfx.lua` (`POSE_MAX_WAIT_S`); `server/src/core/scriptfx.ts` (`RATE`); `OpSetAtStart` in
  `mwscript/transformationextensions.cpp`.
- **What:** `float` turns its object two degrees to and fro and puts it back at its start every 4 s, for ever.
  - **Class table on:** it was world class, so only the sim peer ran it. An object that never rests has its pose sent
    every 2 s. Clients saw each floater jerk to a new angle every 2 s instead of rocking. Seven Underworks (Vivec Hlaalu,
    Hall, Redoran, Telvanni, St. Delyn, St. Olms, and Molag Mar) have 75 to 84 floaters each: about 40 poses a second,
    where a cell may send 20. The rest is refused, and a real gate's pose or a door's sound in that room is refused
    with them.
  - **Class table on or off:** every `SetAtStart` was reported as a move of the object, though it moved nothing. 80
    reports every 4 s fill the queue of 20 script notes a second, so a story note from there waits up to 4 s.
- **Reproduce:** class table on, Vivec, Hlaalu Underworks: watch any crate in the water.
- **Who:** everybody in those rooms. **Severity:** low to medium: a cosmetic jerk for all, a lost gate pose for some.
- **Root cause:** the scanner knew sounds and animations as things each engine may run alone, but not a swing; and
  `SetAtStart` reported a move without looking whether anything moved.
- **Fix:** a script that does nothing but turn its own object and put it back at its start, on its own clock, runs on
  every engine (`isSwing`, class `both`, reason `swing`). In retail that is `float` alone: the gates and cranks take an
  activation and stay shared. A `SetAtStart` that leaves an object where it was is not reported (an actor's still is).
- **Proof:** `server/test/floaterswing.test.ts`: the rule and its near misses; on retail, `float` is `both` and no
  cell's restless objects ask for more poses than the cell may send (failed before: `float` was `world`). The C++ part
  is pinned in the source and compiles with g++ and clang; it was not run.
- **Needs:** the tables (peer rebuild) for the rocking; an engine rebake for the reports.
