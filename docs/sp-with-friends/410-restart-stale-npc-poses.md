# 410: a graceful restart folded NPC poses up to 5 s old

- **Where:** server `src/server.ts` `close()`: `simPeers.stopAll()` (SIGKILL) ran before anything
  asked the sim peer for a fresh snapshot; `src/core/worldstate.ts` (`freezeSimCells`, new).
- **What:** the peer snapshots each held cell every 5 s. At a graceful stop (every deploy) the peer
  was killed at once, and its connection's leave folded the last periodic snapshot into each cell
  doc. An NPC that had walked, fled or been knocked across the room in the last few seconds stood
  back where it was after the restart.
- **Reproduce:** `server/test/shutdownfreeze.test.ts`: a held cell's snapshot at x=100, then
  `close()`: no SimFreeze was ever sent, and the restarted world granted the x=100 pose.
- **Who:** everyone near an NPC across a deploy. **Severity:** low.
- **Fix:** before stopping the peers, `close()` sends SimFreeze (the cluster handover's request;
  actors.lua `MP_SimFreeze` already answers it, so no peer rebuild) for every cell each peer holds
  and waits for the snapshots, at most 1.5 s (`SIM_FREEZE_AT_STOP_MS`); log
  `simpeer.freeze_at_stop {asked, missing}`. Deaths were never at risk (ActorDeath is immediate).
- **Proof:** both tests failed first ("close() sent SimFreeze"), pass after; snapshotleft, cluster,
  clockshutdown pass (33). Needs a server rebuild. OT3-1808.
