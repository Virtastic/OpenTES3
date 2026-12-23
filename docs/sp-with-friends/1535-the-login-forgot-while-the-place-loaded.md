# 1535: when your place took longer than 30 s to load, the login forgot what your running quest scripts remembered

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`restoreScriptVars`), `openmw/files/data/scripts/mp/restoregate.lua` (`gate.tick`).
- **What:** you come back on a slow line, the place you were in loads for a long time, and a quest that runs in the background (a timer, a count, "this has happened
  already") starts again from zero. The zeros are then filed, so the next login has them too.
- **Why:** two waits were counted by the clock on the wall. The kept values wait at most 30 s for their scripts to run, and the scripts are held at most 20 s until all of the
  character is back. Both begin just before the frame that loads the place, and that one frame can be longer than either
  ([924](924-returning-start-loads-a-place-nobody-sees.md): the first picture came after 32 to 75 s on live). The first look after it saw only that the time was up.
- **Who:** returning players on a slow line or a device without the game files, alone or with friends. **Severity:** high for the one it hits, seldom otherwise.
- **Reproduce:** `wasm-build/lua-tests/run.lua` "finding 1535".
- **Fix:** a frame counts as one second at most in both waits. A script that does not start in 30 s of play is given up as before.
- **On the live server (8093645c):** yes, by its source. No log has shown it: the line it writes goes to the player's own console.
- **Proof:** three checks failed before (the values 0, the zeros sent, the scripts let go early) and pass now. Not played; no run here loaded that long. Needs an engine rebake.
