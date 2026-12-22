# 733: a movie clicked away before its first picture made the next one end unseen

- **Where:** `openmw/apps/openmw/mwgui/windowmanagerimp.cpp` (`updateVideoPlayback`), new `mwgui/videostall.hpp`.
- **What:** two quick clicks at the two logos of the title menu, then New Game: the opening movie is not shown, the game
  starts at once. The same for any later movie of that page after one that was skipped before its first picture.
- **How to reproduce:** single player with the retail files; click twice quickly at the logos, wait more than ten seconds in
  the menu, start a new game.
- **Who:** single player mostly (online there are no logos). **Severity:** low.
- **Root cause:** the browser build ends a movie that shows no new picture for 10 s. The last picture and its time were one
  `static` for all movies. A movie skipped before its first picture left "no picture, at that time" behind; the next one has
  no picture on its first tick either, more than ten seconds later by that count, and was ended there.
- **Fix (OT3-2461):** the count belongs to the movie and starts with it.
- **Also checked, no defect:** a movie file that is missing. The engine logs the line, the next frame ends the movie and the
  script goes on; nothing waits for it.
- **Proof:** `videostall.test.ts`: the rule compiled and run, and the wiring (failed before). Found by reading, not seen in a browser.
- **Needs:** an engine rebake.
