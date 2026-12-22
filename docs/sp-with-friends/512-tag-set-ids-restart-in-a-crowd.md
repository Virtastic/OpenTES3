# 512: in a busy cell the actor batches' set ids restarted every ten arrivals

- **Where:** server `src/phase/stream.ts` (`PhaseStreamState.peerState`).
- **What:** the peer names, in one byte, the set of character worlds a batch of NPC poses belongs to. Every
  arrival or departure of a character with a world of their own changes all the sets of the cell. With
  24 such worlds the 255 ids were used up in about ten arrivals and started again at 1, and a batch the
  peer had built a moment earlier then named another set: one character got poses meant for others.
- **Reproduce:** `phasebudget.test.ts` "finding 512": 400 arrivals, 35 ids changed meaning within five states.
- **Who:** crowded cells. **Severity:** low: a few stale poses of actors the client mostly ignores.
- **Fix:** when all ids have been used, a new set takes the id that has been out of use longest. The
  restart (logged, counted) is left for a cell that needs more than 255 sets at once.
- **Proof:** the test failed first (35), passes (0). Needs a server rebuild. OT3-1876.
