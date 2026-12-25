# 555: a dropped connection during character creation, jail or a rest left a dead window or a black screen

- **Where:** client Lua `player.lua` (MP_SessionReset), engine `mwgui/windowmanagerimp.cpp`, `jailscreen.cpp`, `waitdialog.cpp`.
- **What:** when the link drops the client closes every open window, because the server state behind a barter or a chest is gone. Some windows have no server state and have to finish by themselves:
  - **character creation** (name, race, class, birthsign, review): these are drawn apart from their mode, and only their own buttons remove them. With the mode closed, the window stayed on the screen with no cursor and took no clicks, while the ship's scripts went on as if the player had answered. Opening the main menu brings the cursor back, but nothing says so;
  - **a jail term** (about 2 seconds): the screen has faded to black and fades back when the bar runs out. Closed early, the bar never runs out: the screen stays black until the next loading screen, and the term is never served although the bounty is already gone;
  - **a rest or a wait** (under a second): black in the same way, until the next rest or loading screen.
- **Reproduce:** new character, stop the server while the race window is open.
- **Who:** anyone in creation when the server restarts or the link drops. Several minutes of creation are spent in these windows. The jail and rest cases need a drop in a very short moment.
- **Severity:** medium. Not seen live: no link dropped in the last 13 days except by closing or reloading the page.
- **Fix:** the reset leaves the creation windows, a jail term and a rest open, closes what lies over them, and closes everything else as before (shared.closeSessionWindows).
- **Left:** the page holds the game while it reconnects, so a jail term or a rest normally ends after the reconnect. If it ends in the moment before that hold, its hours are not told to the server and the clock goes back. A level-up window is still closed; the next rest opens it again.
- **Proof:** Lua runner, "a session reset leaves a window that has to finish": five checks failed first. They run the reset's own line against a copy of the mode stack. What the engine then does with the windows is read from the C++; not played then. In a browser: s1801 passed on `65b8c54f`, 24 December, 11:04 UTC: the creation window; a jail term and a rest are not in it. Engine rebake (client Lua). OT3-2006.
