# 2107: the rest of the frame ran over a movie that a quest had started

- **Where:** `openmw/apps/openmw/mwgui/windowmanagerimp.cpp` (`playVideo`, new `startWaitingVideo`), `openmw/apps/openmw/engine.cpp` (`frame`).
- **What the player gets,** by movie (the whole list: [movies-and-other-stops.md](movies-and-other-stops.md)):
  - `bm_wereend` (the last dream of the werewolf's side): the script goes on to `PositionCell` into the glacier. The movie's black
    ground already lay over everything, the loading screen too: a black screen for as long as the place took to load.
  - every werewolf movie: `BecomeWereWolf` in the same frame hides the inventory and magic windows, and that switches the world on again
    behind the picture. It was drawn unseen for the whole movie. A click did not end the movie any more either.
  - `bm_endgame` and `mw_cavern`: a sound begun later in the frame (the weather of the glacier after the teleport, the ring picked up) was not
    held back with the others. It was heard over the movie.
- **How to reproduce:** any movie script above, with the movie's file there. Not seen in a run: the harness has none of these files.
- **Who:** everybody whose files hold the movie, alone and online. **Severity:** medium. The line is in the live version too.
- **Root cause:** the desktop stops inside `playVideo` until the movie is over. The browser build cannot; it started the movie at once,
  paused the sounds and switched the world off, and then the rest of the frame worked against it. 2106 (Escape) was one face of it.
- **Fix (OT3-3208):** `playVideo` only notes the movie. `Engine::frame` starts it after everything the frame does, before anything is drawn,
  so no picture of the game shows in between. The logos and a new game at the start begin on the first frame's tick, as before.
- **What still differs from the desktop:** what the script says after the movie is done before it is seen, not after. The player sees a
  difference in one place only: at `bm_wereend` the loading screen of the glacier comes before the movie.
- **Proof:** `movieheld734.test.ts`, 2107 (the wiring; fails on the old source); C++ syntax gate. s2134 shows that a movie still starts, plays and ends.
- **Needs:** an engine rebake.
