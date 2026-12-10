# 351: the actor relay paid for a log line on every recipient of every batch

- **Where:** `server/src/core/worldstate.ts` `handleActorMoveBatch` (`deliver`), `noteRelay`.
- **What:** the sim peer streams each held cell at ~20 Hz per tag set and the server fans every
  batch out to everyone in the 3x3. Per recipient it built a `${name}@${cellKey}` string, bumped a
  string-keyed Map and read the clock, all for the `actor.relay_stats` line written every 30 s.
  That was about a third of the relay's CPU, and all of it was garbage.
- **Reproduce:** `server/test/actorrelaycost.test.ts`: 40 players around one held cell, 30 actors
  per batch, best of 5 rounds of 4000 batches.
- **Who:** the server's event loop, which scales with players x streamed cells x 20 Hz.
- **Severity:** low (CPU headroom at scale, nothing a player sees on its own).
- **Fix (OT3-1765):** the per-recipient counts are kept by Player object and cell (`noteRelayTo`,
  with no allocation once the entry exists and no clock read). They are named only when the line
  is written, so the line is unchanged; the test pins its content.
- **Numbers:** 370-390 ns per recipient before the fix, 255-270 ns after (the test's threshold is
  310). Server only: no rebake, no peer rebuild.
- **Measured and fine (no change):** the position fan-out (`MoveBroadcaster.tick`, configured
  interest) costs 54 us for 10 players in one cell, 159 us for 20, 616 us for 40 and 3.5 ms for
  100, against a 66 ms tick. It is O(n^2) only because the output is (each pose reaches each
  viewer, one encode per recipient frame), and it was already indexed (OT3-509/525). The 2 s pass
  (pvp pairs incremental, party updates through the cached partyOf, cast/progress checks, AFK)
  is linear in players. `sweepVariants` is variants x players (`phaseHasMembers` walks the
  roster), which is small while variants are few.
