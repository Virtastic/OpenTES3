# 678: a second dropped connection after a reload put globals, a rank and a finished script back

- **Where:** `openmw/files/data/scripts/mp/outbox.lua` (`stored`), `quests.lua` (`applyStoredTail`, `restoreStanding`,
  `MP_JournalSync`).
- **What:** two fixes of the same week against each other. Finding 1157: a reloaded page applies what its storage still held
  (stages, topics, factions, bounty, globals, started scripts). Finding 1158: on a rejoin of the same page, what the
  scripts did while the link was down stays. The entries out of storage kept their mark until the server confirmed them, so
  on a page that was reloaded and then lost the link again before that, the next restore applied them a second time, over
  what the player and the scripts had done since.
- **How to get there:** a connection that comes and goes (a train, a weak mobile link): reload, play on, drop within the
  time the tail needs to be sent and confirmed (up to 20 s for a full one).
- **What the player notices:** a quest global goes back to its older value, and the server is told that value too; a rank
  gained since is gone until the next login; a script that had run to its end runs its last act again.
- **Severity:** medium. Rare, but the global and the script are not put right by a login.
- **Fix:** an entry out of storage is applied once. Each reader says when it has taken its own: the standing where the
  player's record is applied (which can be seconds after RestoreDone), the rest at RestoreDone. All of it is still sent.
- **Proof:** Lua runner, "finding 678" (in the block of finding 1157): 4 checks failed before, pass after; three more hold
  the cases that must stay (still sent; a drop before the restore was through; a record after RestoreDone). Not run in a
  browser. Engine rebake. OT3-2251.
