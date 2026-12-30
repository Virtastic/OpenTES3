# 2803: a trade made large and small again stood partly outside a narrow window

- **Where:** `WindowManager::toggleMaximized` (`openmw/apps/openmw/mwgui/windowmanagerimp.cpp`).
- **What:** Shift and a double click on a window's title make it large, and small again. Only here the window is not kept inside the
  picture. A trade is at least 428 units wide and begins at 0.6 of the picture: in half of a 1920 screen its right 44 units lie
  outside, in half of a 1366 one 154.
- **Who:** hardly anybody (a hidden key, a narrow window). Moving the window mends it. **Severity:** low.
- **Not mended (OT3-3738):** one line, `WindowBase::clampWindowCoordinates(window)` after `setCoord`, as everywhere else.
