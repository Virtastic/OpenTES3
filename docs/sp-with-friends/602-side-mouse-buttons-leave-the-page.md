# 602: the mouse's side buttons cannot be bound, and pressing one asks to leave the page

- **Where:** `play/index.html` (`SIDEBUTTONS`), `openmw/apps/openmw/engine.cpp` (`omw_mouse_button`).
- **What:** in Options, Controls, a side button does nothing when a binding waits for a key, though the
  original game and desktop OpenMW take it. In play, a thumb on it is the browser's Back: the
  "Leave site?" question comes up over the fight, and Enter on it ends the session.
- **Severity:** medium.
- **Root cause:** SDL's emscripten backend knows the left, middle and right buttons only
  (`Emscripten_HandleMouseButton`: `default: return 0`), so the event is neither handed on nor
  prevented, and the browser acts on it.
- **Fix (OT3-1925, page and engine):** while the game runs the page prevents the browser's action for
  buttons 3 and 4 and hands them to the engine, which queues them as SDL's X1 and X2. From there they
  are ordinary buttons: bound in Options, saved, seen by Lua.
- **Proof:** `server/test/sidebuttons.test.ts` (fails on the old page). In Chromium 159 a Back press
  left a test page, and did not when both halves of the click were prevented. The engine half is
  compiled and read, not run. Firefox was not measured.
