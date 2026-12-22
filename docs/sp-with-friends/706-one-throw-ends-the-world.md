# 706: one throw in the server's two-second beat ended the world for everyone

- **Where:** `server/src/server.ts` `simPeerTick`, new `server/src/core/beat.ts`.
- **What:** some twenty passes (party, phases, sim peer, spawns, escorts, private fights, respawns, titles, away
  leaders) ran one after another in one timer callback. A throw out of a timer is an uncaughtException and `main.ts`
  ends the process on it: everybody is on the reconnect screen, and if the row that caused it is a saved one, it
  happens again two seconds after the restart. The ten-second presence beat has been guarded for this reason since a
  contended database write ended the world. This release adds passes (`calms`, `respawnDead`) and new saved rows
  that the passes read.
- **Who:** everyone in the world. **Severity:** high if it happens. **No throw is known:** this is a guard, not the
  repair of one that was seen.
- **Fix:** each pass stands alone. One that throws is logged with its name (`server.beat_failed`, at most once a
  minute per pass; metric `opentes3_beat_failures_total`), the others run, and the next beat tries it again.
- **Proof:** `server/test/beatguard.test.ts` (failed first: the injected throw reached the process). Needs a peer
  rebuild (server).
- **Ticket:** OT3-2169.
