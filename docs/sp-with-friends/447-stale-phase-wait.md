# 447: a wait for the peer's phase was counted from an earlier visit

- **Where:** `server/src/core/worldstate.ts` `awaitsPeerPhase`, `notePeerPhases`, `authorityLeave`.
- **What:** a player whose world differs from the shared one in a cell (they killed or hid somebody there)
  gets no NPC poses of that cell until the sim peer says it has applied their phase, for at most 2 s
  (OT3-829). When the player left before the peer had answered, the start of that wait stayed on file. On
  the next visit, days later, the 2 s were long over: the poses were let through at once, before the peer
  had applied the phase, and the NPC the player had killed was streamed to them alive for a moment.
- **Live evidence:** `phase.peer_ack_timeout` three times in nine days, all at -5,-5, with `waitedMs` of
  451,593,536, 262,519,868 and 714,113,608 (3 to 8 days) and the peer's answer still pending.
- **Who:** a player returning to a cell with their own story state. **Severity:** low (a flicker).
- **Fix:** a wait ends when its phase leaves the cell, and what the peer had applied or was asked to apply is
  forgotten when it lets the cell go.
- **Proof:** `server/test/phaseack.test.ts`, 2 new tests (the peer kept the cell; the peer let it go), both
  failed first with the killed NPC in the returning player's frames. Needs a **server rebuild**. OT3-1845.
