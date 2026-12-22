# 1157: a reload during a dead connection undid the player's last step on their own screen

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`MP_JournalSync`, `restoreStanding`), `outbox.lua`, `global.lua`.
- **What:** finding 405 stores what the server has not confirmed and sends it again from the reloaded page. That page is
  new: its engine holds only what the server's sync said, and the sync was written before the replay arrived. The code
  noted "not acknowledged yet, kept", which is right on a page that still has the state and wrong on a new one.
- **What the player notices:** the game hangs on a dead connection, they finish a line, press reload, and the step is
  gone: old stage, old globals, no faction, no topic, no script, until the next login. The giver offers the old line.
- **Severity:** medium. The server has the step, so the next login is right.
- **Fix:** what came out of storage is applied to this page's engine as well: stages and topics with the journal sync,
  factions and bounty with the standing, globals and started scripts at RestoreDone, before MWScript is let go.
- **Proof:** Lua runner, "finding 1157": 4 checks failed before, pass after. Engine rebake. No run in a browser yet.
  OT3-2182.
