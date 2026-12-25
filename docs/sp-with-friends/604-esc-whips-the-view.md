# 604: pressing Esc in play whips the view round before the menu opens

- **Where:** `openmw/components/sdlutil/sdlinputwrapper.cpp` (`capture`).
- **What:** with the mouse captured, press Esc while the hand still moves: the view jumps by up to half
  a turn and more, and after the menu the character faces somewhere else. The same when the browser ends
  the capture for its own reasons. A game window without the focus (on a second monitor, after Alt+Tab)
  also turned its view when the cursor passed over it.
- **Severity:** medium (a fight or a cliff edge is where Esc gets pressed).
- **Root cause:** the browser ends the pointer lock at once; the page presses Escape for the game a
  quarter of a second later (OT3-326), so the game is still in play. SDL then reports the free cursor's
  position, and counts its first step from its own cursor, which had drifted during the lock to
  wherever the turning took it, usually an edge of the window. The engine took every motion on the web
  as the camera's, because in some browsers no lock is ever given.
- **Fix (OT3-1941, engine):** once a lock has been held, motion in play is the camera's only while it
  is. Where none was ever given, nothing changes. In windows and menus the cursor works as before.
- **Proof:** `server/test/freecursorlook.test.ts` compiles the rule and runs it on a model of SDL
  2.32.10's motion code: a step from an edge at 1919 to 700 turned the view by 1210 pixels in all, now
  by none. Not yet run in a browser: it needs a rebake.
