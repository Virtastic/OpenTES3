# 800: a respawn, a Follow or a staff move just after a login was undone

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`restorePositionTick`, `MP_PlayerResurrect`,
  `MP_PartyFollowGo`, the staff `teleportFn`).
- **What:** for 8 seconds after a login the page keeps putting the player back on the spot where they logged out,
  because the engine may still move them late. Only an accepted invite, a script's move and the player's own keys
  ended that. A move the server ordered in those seconds was undone on the next tick:
  - A player who died and reloaded, or came back after the wait had run out, was sent to the respawn point 1.5 s after
    the login and then put back in the room where they had died, beside whatever killed them. Their controls are off
    until they stand up, so no key could end the hold first.
  - A Follow took the fare and brought the friend back to where they had logged out.
  - A staff move and `/stuck` had the same end.
- **Live:** 2026-12-22, the only respawn after a relog in the log: respawn sent at 1.5 s, at the respawn point at 3.40 s,
  back in the old room at 3.47 s.
- **Reproduce:** Lua runner, "finding 800".
- **Who:** anyone who reloads while dead, or follows their party just after joining. **Severity:** high.
- **Fix:** every move the server orders ends the hold and drops the logout spot from a login record that is still waiting
  (`kit.orderedMove`), as an accepted invite already did.
- **Kept:** a player stood up where they lie (a death the peer never confirmed) is not moved, so the hold stays on.
- **Proof:** Lua runner "finding 800": 6 checks failed before and pass after. Not played in a browser. Engine rebake.
  OT3-2071.
