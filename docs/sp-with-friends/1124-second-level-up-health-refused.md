# 1124: the health of a second level-up within ten seconds was refused

- **Where:** `server/src/core/playerstate.ts` (`newBase`, the check `base_step`).
- **What:** with enough skill increases for two levels, two short rests give two level-ups a few seconds apart. The server took
  both levels (finding 039) but refused the health of the second one, counted an anomaly on the account, and the simulator's
  copy fought with the old maximum until the client said it again 11 seconds later.
- **Who:** anybody who levels twice in a row. **Severity:** low. No such refusal in the live log of 216 hours.
- **Cause:** one change of a maximum per ten seconds, whatever its size.
- **Fix (OT3-2236):** the budget is 60 points in ten seconds. One step could already be 60 points, so a cheat gets no more
  than before.
- **Proof:** `server/test/levelhealth1123.test.ts`, second test: failed before; it also checks that a ramp of 50 points at a
  time is still refused. Server rebuild only. No scenario has run.
