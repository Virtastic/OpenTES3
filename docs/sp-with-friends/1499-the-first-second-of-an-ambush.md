# 1499: somebody a script switches on took no blow until the next sweep

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`premarkDisabled`, `attachActorPuppets`), `openmw/files/data/scripts/mp/global.lua`.
- **What:** a quest's script switches somebody on beside you (the assassins of CO_12, Capiton) and you are already swinging. The blow does nothing:
  no wound, no sound, and the server is not told of it.
- **Why:** since finding 1466 whoever is switched off is marked beforehand as the simulator's, so that no damage is kept on your page alone. The
  script that tells the server of a blow came later: with the first pose of the body, at worst with the next sweep of the cell, which runs once a second.
  Before 1466 the blow was seen on the page and taken back by the next health report, so it did not count then either.
- **Who:** only somebody already striking in the first second. **Severity:** low to medium.
- **Reproduce:** `wasm-build/lua-tests/run.lua` "finding 1499".
- **Fix:** the engine tells the global script when an actor comes into the scene (`onActorActive`); one who was marked gets the script at once.
- **Proof:** the runner's checks failed before and pass now. Not played. Needs an engine rebake.
