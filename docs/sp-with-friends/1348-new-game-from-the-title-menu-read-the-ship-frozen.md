# 1348: "New Game" from the title menu read the prison ship one piece at a time, with the page frozen

- **Where:** the boot list in `play/index.html`; `play/streamfs.js`.
- **What:** single player with the hosted files. "New Game" loads the ship in one call, and the engine asked for every 2 MB
  piece of it itself while the page stood still. An online character's first start has those pieces in the boot's download.
- **How found:** by reading, after finding 1347. No live line names it.
- **Who:** everybody who starts a new single-player game and does not hold these files yet. **Severity:** high on a slow line.
- **Fix (OT3-2890, page only):** the pieces, the intro film and the guide's lines are fetched behind the logos and the menu.
  - Without a save they come at once, several at a time. The menus of the new character (finding 662) follow.
  - With a save they come last, one at a time, after everything a loaded game may need.
  - The page decides once the browser has handed over the saves. Saves that could not all be read count as saves.
  - Nothing is fetched ahead when the browser asks to save data, or when it can store nothing.
- **Tests:** `newgameahead.test.ts`: the order in both cases, no piece asked for twice, and the saves handed over late.
- **Measured** in Firefox 162 (WebGL2 in software, an empty profile, all requests through one line of the given speed, "New"
  clicked 16 s after the menu was up). Time the game stood still for files, one run each, before and after 1347 and this:

  | line | start to the menu | the load after "New" |
  |---|---|---|
  | 100 Mbit/s | 11.8 s, now 2.2 s | 9.7 s, now 3.2 s |
  | 20 Mbit/s | 40.0 s, now 2.2 s | 35.7 s, now 10.9 s |

  - At 20 Mbit/s the menu was up 20 s sooner. At 100 Mbit/s it was not (97 s and 101 s, most of it the software drawing).
  - Somebody who clicks "New" sooner gains less in the load: the pieces are still on their way.
- **Left:** 77 reads remain in the load at 20 Mbit/s; which of them came from the line was not separated. The case with a
  save is proven by the tests only.
