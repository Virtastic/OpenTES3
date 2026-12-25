# 2106: Escape did not end a movie that a quest had started

- **Where:** `openmw/apps/openmw/mwgui/windowmanagerimp.cpp` (`updateVideoPlayback`), `mwgui/keyboardnavigation.cpp` (`onFrame`).
- **What:** the movies of the story (Azura at the end of the main quest, the Sixth House dreams, the werewolf ones) could not be
  skipped with the keyboard. The opening movie of a new game can: it starts outside a running frame.
- **How to reproduce:** s2134 on 60271e3a (2026-12-23): `PlayBink "mw_end.bik" 1` from a script, then Escape. The movie went on
  for the 20 s the scenario waits.
- **Who:** everybody whose own file of that movie is there, alone and online. **Severity:** medium: a movie is watched to its
  end, nothing is lost. The line is in the live version too.
- **Root cause:** the browser build cannot stop inside `playVideo` as the desktop does. A script starts the movie in the middle
  of a frame and the rest of that frame still runs. `KeyboardNavigation::onFrame` then finds no window open and takes the key
  focus away, or gives it back to the Goodbye button of the open dialogue. The key reached no movie.
- **Fix (OT3-3192):** the movie takes the key focus back on each of its own ticks, before the input is read.
- **Also covered:** keys pressed during the movie no longer reach a button behind it.
- **Proof:** `movieheld734.test.ts` (the wiring); s2134 on the next bake.
- **Needs:** an engine rebake.
