# 169: online save, load and New Game opened during a reconnect window

- **Where:** `openmw/apps/openmw/mwstate/statemanagerimp.cpp` (`saveGame`, `loadGame`,
  `askLoadRecent`), `openmw/apps/openmw/mwgui/mainmenu.cpp` (`updateMenu`).
- **What:** online the server keeps the one save, so the client refuses to save or load and the
  menu hides New Game, Save and Load. Every one of those guards read the socket's state
  (`NetManager::State::Joined`). A drop or a server restart ("you will be reconnected where you
  stand") leaves the player in the world for seconds to minutes with the session Offline or
  Connecting. In that window F5 wrote a local save into `/userdata`, F9 loaded one (`cleanup()`,
  then the old character: position, inventory, quests), the Esc menu offered New Game, Save and
  Load, and a death opened the load-recent main menu.
- **Single-player habit:** quick-save before a fight, quick-load after. Online that rewinds the
  client's character away from the server's; the reloaded client then declares its old inventory,
  including items since given to a friend (a dupe attempt the bounded inventory checks must catch,
  and a desync for an honest player).
- **Reproduce:** online, wait for a server restart notice (or pull the network), press F5 during
  the reconnect; on the next drop press F9.
- **Who:** every online player, during drops and restarts. **Severity:** medium.
- **Root cause:** "online" was read as "socket joined"; the console gate (actionmanager.cpp)
  already used the boot's `OPENMW_MP_URL`, which holds for the whole session.
- **Fix:** `isOnlineSession()` (`OPENMW_MP_URL` set) for all three StateManager guards, and the
  same test for the main menu's buttons. The local single-player game (no `OPENMW_MP_URL`) is
  unchanged. OT3-1643.
- **Proof:** `server/test/online-save-guard.test.ts` (2 pass), `sploadprompt.test.ts` 9 pass, Lua
  runner's askLoadRecent check updated (RUNNER COMPLETE). Needs an engine rebake.
