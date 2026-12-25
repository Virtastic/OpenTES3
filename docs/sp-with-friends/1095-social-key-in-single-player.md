# 1095: single player listed a "Social" key that did nothing

- **Where:** `openmw/apps/openmw/mwgui/settingswindow.cpp` (`updateControlsBox`).
- **What:** Options > Controls had a row "Social" (key O, and one for the controller) in single player too. It opens the online
  game's hub; single player has none, so the key did nothing there.
- **Who:** every single player who opens the controls. **Severity:** low.
- **Fix (OT3-2428, engine rebake):** the row is left out when there is no server. A binding stored for it is kept.
- **Proof:** `server/test/spvanillarules.test.ts`, "finding 1095" (failed first).
