# 198: a jail term over 30 days snapped the prisoner's calendar back between its split answers

- **Where:** `openmw/files/data/scripts/mp/world.lua` `handlers.MP_TimeOffset` (client Lua).
- **What:** finding 126 sends a jail jump over the server's 720 h cap as several WorldTimeRequests
  (a 40-day term: 720 + 240). The server (m7.ts personalRest) answers each with its own TimeOffset
  (the running total). The first answer dropped the whole in-flight jump (`pendingJump`) and added
  back only its 720 h, so until the second answer the slew target sat 240 h behind the clock. Over
  SNAP_HOURS (48) the slew snaps: the prisoner's calendar went back ten days, then forward again.
- **Repro:** bounty over 3000, go to jail; when the two answers land in different frames the
  calendar reads ten days earlier for a moment. Lua runner: day 25 -> 15 after the first answer.
- **Who:** a jailed character with a bounty over 3000 (rare). Day-counter scripts (rent, WaitOneDay,
  the smiths) count a change of Day as a new day, so they count extra days; DaysPassed readers jump.
- **Severity:** low.
- **Root cause:** an answer swapped out all in-flight hours instead of only the hours it covered.
- **Fix (OT3-1694):** `covered = min(pendingJump, growth of the server total)`; only that is
  swapped. Hours still in flight keep the sky hold (`pendingSky`). A single rest is unchanged.
- **Proof:** Lua runner "finding 198" (fails before: day=15), 4404 passed, 0 failed. Client Lua:
  needs an engine rebake.
- **Left as is (fixed since as finding 199, OT3-1695):** a WorldTime heartbeat landing between a rest and its answer still drops the
  in-flight hours until the answer (a short slew back of under 24 h, about 0.2% of rests).
