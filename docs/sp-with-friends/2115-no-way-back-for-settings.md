# 2115: starting over with the original settings lost the online world, and no player was told how

- **Where:** `play/index.html`: the reload at the top, the reset where the player's store is read, the error screens.
- **What:** `resetcfg=1` in the game's address takes a player's saved settings back. Nothing told a player of it. Online it did not
  even work: the game's address is bare there, a reload puts the world back from this tab's memory, but only when nothing followed
  the "?". With `resetcfg=1`, or support's `tier=` or `renderer=`, added by hand the world was gone. And the switch stayed in the
  address, so each later reload took the settings again.
- **Who:** a player whose own settings keep the game from starting or break it, and whoever helps them. **Severity:** medium.
- **Fix (OT3-3216, page only):**
  - These three switches keep the online world. Any other query still means another game.
  - `resetcfg=1` leaves the address once it has worked.
  - Four error screens (did not finish starting, engine crashed, fatal error, out of memory) say below their button: "If this
    happens every time, reset the settings. / Your keys, characters, saves and login stay as they are." The words "reset the
    settings" are the link. Not shown on a start that already was such a one, and nothing is added in the game.
- **What goes:** `config/openmw/settings.cfg` of this game's own store in this browser, nothing else. Online and single player have a
  store each.
- **Not covered:** a game that runs but cannot be seen or used shows no error screen. There support gives the address switch.
- **Proof:** `server/test/resetsettings2115.test.ts` (four tests; three fail on the old page, two of them because the new parts are
  not there). The real page in Chromium 159 with a stand-in for the engine and its files: error screen, Tab, Enter on the link, the
  same online world again, the settings gone, keys, save and session still there, the address clean. Not tried with the real engine.
