# 071: a killed actor some script Enables stands up again in the session

| | |
|---|---|
| Where | server/src/core/worldstate.ts `hideCorpseForNow`, `pushViewShift` |
| Ticket | OT3-1501 (child of OT3-1063); follows OT3-1481 (relog path) |
| Category | per-character world, kill effects, quests |
| Severity | medium |
| Status | fixed, unbaked (peer only) |

## What
OT3-1481 made a character's `dead` fact on a ref some script Enables (ContentTable.enableTargets) reach
a relogged engine as a corpse, not a hide. In the session two paths still hid such a body with
`ObjectEnabled false`:

1. `hideCorpseForNow`: a private fight's body whose holder never answered the seed ask
   (`FORK_CORPSE_WAIT_MS`, 8 s), or an emptied quest carrier (OT3-758).
2. `pushViewShift` deltas: a `dead` fact gained when the view shifts (joining a party, the anchor changing).

A script waiting on `GetDisabled == 1` (hunter3Script in the Skaal tomb: `... Enable`) then stood the
killed actor back up, alive, on the killer's screen.

## Reproduce
Kill a script-enabled actor in a private fight (s1221's skaal_hunter2) with the holder slow to answer;
~8 s later it stands up again.

## Fix
`hideCorpseForNow` sends nothing for a script enable target (the body died on those screens and reads
`GetDisabled 0`; log `phase.private_corpse_kept`). `pushViewShift` sends a `CellSnapshotReplace` (whose
`cellStateBody` lists the ref in `deaths`) whenever such a `dead` fact is gained.

## Proof
`server/test/phasefork.test.ts` "OT3-1501 wired: an unanswered fork body some script Enables is not
hidden" fails on the old code; phasefork + viewerfacts pass (71). Peer (tier2) rebuild, no engine rebake.
A harness run of s1221 is the end-to-end evidence (not run).
