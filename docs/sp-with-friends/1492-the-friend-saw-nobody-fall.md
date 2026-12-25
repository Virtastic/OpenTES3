# 1492: a friend beside you did not see the one fall whom your quest's script killed

- **Where:** `server/src/core/worldstate.ts` (`pushFactDelta`).
- **What a player sees:** you hunt with the Skaal with a friend beside you. The script kills Sattir (BM_BearHunt1) on your page. On your friend's page
  he stands there for good. Somebody whom no script had sent off first (Dovor Oren, Jeleen) goes out like a light instead. The
  body is there once the friend has left the place and come back.
- **Cause:** findings 1490 and 1491 leave a body for whoever arrives later. For somebody who is there already the change "alive -> dead" still meant
  "hide", and "on a walk -> dead" meant "you have seen the death". The simulator never reports a death that a script made on a page, so nobody had.
- **Reproduce:** `server/test/friendseesfall1492.test.ts`.
- **Who:** friends who play a quest together, for the 32 actors listed in 1491. **Severity:** medium, looks and confusion; no quest stops.
- **Fix:** whoever sees that world is told the death, marked as not their own kill, so the dead one's script runs once, on the leader's page. When a
  script clears the body away later, it goes for the friend too. A stranger is told nothing.
- **Proof:** the test (both ways of standing there; fails without the fix). Not played in a browser. Server rebuild only.
