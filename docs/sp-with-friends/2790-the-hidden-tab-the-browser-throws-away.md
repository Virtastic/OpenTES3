# 2790: a single-player tab in the background could be thrown away by the browser, and everything since the last save with it

- **Where:** `play/index.html` (the frame pump, `park` and `awaySave`), `openmw/apps/openmw/mwstate/statemanagerimp.cpp` (`awaySave`), `engine.cpp` (`omw_away_save`).
- **What:** a player looks something up in another tab and stays there. When memory runs short, Chrome and Edge drop tabs that have been hidden for ten minutes or more; Firefox unloads tabs too.
  The page is told nothing, and the question "Leave site?" does not protect a tab. Back in the tab, the page loads anew and the game is where it was saved last.
  The game is a likely victim: it is by far the largest tab, and since [1090](1090-single-player-goes-on-in-a-hidden-tab.md) it is silent and stands still.
- **Who:** the single-player game only. Online the server keeps the character.
- **Severity:** high (progress lost), how often is not known. In the live log such an end reads `[boot] last run end=discarded`.
- **Found:** by reading (25 December 2026). Not seen on a computer.
- **Root cause:** the desktop game has no such case. The page flushed what was saved, but never saved.

## The mend (OT3-3742): engine image and page, not for 1 January

After two minutes in the background the page asks the engine for an "Autosave".

| question | answer |
|---|---|
| Does the engine run it while no frames run? | Yes, by reading: the call stands between two frames and draws nothing, as the save after a lost graphics card does ([1086](1086-lost-graphics-card-drops-progress.md)), and that one was seen to write a whole save in Chromium. |
| Does it reach the disk in time? | The engine starts the flush to the browser's store itself, right after the file is whole. A tab is thrown away after ten minutes at the earliest, so about seven are left (a browser may let the timer of a hidden tab run only once a minute). s2478 looks into the store while the tab is still hidden. |
| When is it refused? | Wherever F5 is refused (character creation, a conversation, any window but the menu and the rest window, a message box), and besides: dead, a movie, a load just asked for, the controls taken away by a scene, online. Nobody's conversation is ended by it. |
| How often? | Once per hiding, and only if at least 30 seconds were played since the last save or load. |
| What does it replace? | Only a save named "Autosave", the oldest one, as the save before a rest does; the two share their place. Never a save the player named, nor a quicksave. The old file stays until the new one is whole ([1089](1089-half-a-save-replaces-the-good-one.md)). |
| F9 and "load your last save?" after a death | They go on meaning the player's own last save while the game runs. Only where this save has taken the place of that very file (the player went on from the Autosave) they mean this one: anything older is not what the player played on from. After the page has loaded anew, F9 takes the newest save, and that is this one. |
| How long does the return wait? | Not at all, unless the player comes back in the very moment of the save: then as long as the save takes. The page writes the time into its log. Not measured; a quicksave takes at least as long. |
| A full disk, a private window | With less than 64 MB left in the browser's store nothing is tried. The engine puts up no box when this save fails, and the page says nothing about a flush that fails while the tab is hidden. |

- **What is left:** when the store goes on refusing after the player is back, the page's minute flush says so once, as before ([089](089-sp-save-not-stored-silently.md)). That one is wanted: the player's own next save would be lost too.
- **Also:** a player who presses F5 and changes tabs at once hears of a flush that failed only at the next one after coming back, at most a minute later.
- **Not at the last moment (`pagehide`, `freeze`):** the save itself would finish there, the flush to the store would not: it is asynchronous, and the browser does not wait for it. A thrown away tab gets neither event anyway.
- **Not covered:** a conversation or a shop left open keeps the old risk. Saving there would have to end the conversation, and the player would come back to that.
- **Tests:** `server/test/awaysave2790.test.ts`. Tried by hand on a simulated clock: asked once per hiding, 120 s after the tab was hidden; the old page never asks. The test runner, the syntax gate and s2478 are not run.
