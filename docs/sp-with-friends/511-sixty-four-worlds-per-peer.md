# 511: the one sim peer could hold only 64 different character worlds

- **Where:** engine `openmw/apps/openmw/mwmp/phases.cpp`, `mwphysics/ptrholder.hpp`, `phasefilter.hpp`;
  server `src/phase/budget.ts` (`ENGINE_PHASE_BITS`), `[phases] maxActivePerRegion`.
- **What:** each character's differences from the shared world (who is dead, enabled or moved for them) are
  a phase, and the peer gave each phase one bit of a 64-bit word. One peer runs the whole world, so at most
  64 such worlds could exist at once. Past that the server simulated the extra characters in the shared
  world: people dead for them blocked and attacked them, and an NPC only their quest enables stood
  inert.
- **Reproduce:** `server/test/crowdquests.test.ts`: 100 characters, each of whom killed a different local,
  over 20 places. With the old caps 40 of them were simulated in the wrong world. The model on the
  retail tables asks for 56 phases at 100 players, 95 at 200 and 157 at 400 (later weeks, independent
  progress; players in lockstep ask for far fewer).
- **Who:** from about 100 players online. **Severity:** high at that size, none on a small server.
- **Fix:** the mask is 256 bits (`mwmp/phasemask.hpp`). An untagged object, which is every object of an
  unphased cell, still costs the physics one load; a tagged pair costs four ANDs instead of one. A
  worker thread can read a mask while it changes, so a retag stores old and new together first: the
  object is never seen without any phase. Caps: 240 per world (80 kept for quest actors and private
  fights), 24 per cell (12 kept), alert at 12.
- **Proof:** the crowd test failed with the old caps and passes. The engine tests in
  `openmw_tests/mwmp/testphases.cpp` were compiled and run natively: 9 pass (240 phases never meet;
  200,000 retags under a reading thread, never empty). syn-hooks ok in every mode for the 12
  engine files. **Not run on a real peer, and the peer's frame cost with 100+ phases is not measured.**
  Needs a peer rebuild; the engine shares the code, so the next engine bake changes with it. OT3-1858.
- **Must ship together:** the server caps and the peer engine (one image). A `maxActivePerRegion` set by hand
  in a live config still wins.
