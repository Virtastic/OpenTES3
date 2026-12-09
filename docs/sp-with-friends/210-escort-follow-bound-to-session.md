# 210: a quest escort copy follows a session id, not the character

- **Where:** `server/src/phase/escort.ts` (EscortForks: `start`, `sweep`).
- **What:** an escort copy's `follow` was the leader's player (session) id. Only the leader's own
  quest script re-ordering the NPC rebound it. When the leader relogged (new id) the copy stood
  frozen beside them; when the leader logged out while a party member walked on with the copy, it
  stood frozen too, and since a member was beside it the 120 s abandonment never fired. The
  member's own re-talk returned `already` and changed nothing. Vanilla's escort follows "the
  player" again after a load.
- **Reproduce:** A and B partied; A starts a phase-relevant escort (AiFollow/AiEscort player);
  A relogs (or logs out, B stays). The copy no longer moves.
- **Who:** any escort-quest player who relogs mid-escort; any party whose leader leaves.
- **Severity:** medium (escort quest stalled until a staff `/forks end` or walking off for 2 min).
- **Root cause:** follow bound to a session id; no rebind path like the shared followers'
  `rebindFollows` (worldstate.ts).
- **Fix (OT3-1696):** the 2 s sweep rebinds the copy to the leader's live session in or beside its
  cell, else to another member's there (`phase.escort_rebound`, `escort_rebound` metric).
- **Proof:** `server/test/escort.test.ts` "finding 210" (fails before, passes after). Server only:
  peer image rebuild, no engine rebake. Scenario: s1630-escort-rebinds-after-relog.mjs (unrun).
