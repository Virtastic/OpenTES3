# 1871: the second of two honest level-ups in a row was counted as one without skill increases

- **Where:** `server/src/core/progresscheck.ts` (`noteLevelUp`), called by `playerstate.ts` `handleLevel`.
- **What:** a level-up takes ten skill increases off the count and leaves the rest. The observe-only progress check started
  from nothing after each level-up, so with 25 increases stored (long training, no sleep) the first level was counted
  `level_ok` and the second `level_no_skill`, with a log line `state.progress_implausible`.
- **Who:** anybody who levels twice without 10 new increases in the same session between the two. Nothing is refused today; an
  honest player would lose a level on the day the check is switched on. **Severity:** low.
- **How to reproduce:** 25 increases, sleep, accept the level, rest an hour, accept the next one.
- **Cause:** `s.base = 0; s.rises = 0` after a level, whatever was left.
- **Fix (OT3-2983):** what is left is carried over: at most what the check itself saw beyond the ten, and at most the count the
  same declaration still shows. Increases in skills outside the class, which the check cannot tell apart, are therefore not
  saved up for later levels.
- **Proof:** `server/test/levelleft1871.test.ts` (the first test failed before; the other holds the limits). Server rebuild
  only. No scenario has run.
